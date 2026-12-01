import { Role, ServiceStatus, TimelineEventType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthUser } from '../middleware/auth.js';
import { ensureDueRecordForVehicle } from './dueEvaluator.js';

const STATUS_LABELS: Record<ServiceStatus, string> = {
  DUE: 'Due',
  BOOKED: 'Booked',
  IN_SERVICE: 'In Service',
  COMPLETED: 'Completed',
};

const VALID_NEXT_STATUS: Record<ServiceStatus, ServiceStatus | null> = {
  DUE: ServiceStatus.BOOKED,
  BOOKED: ServiceStatus.IN_SERVICE,
  IN_SERVICE: ServiceStatus.COMPLETED,
  COMPLETED: null,
};

export interface TransitionInput {
  targetStatus: ServiceStatus;
  bookedDate?: string;
  technicianIds?: string[];
  completedOdometer?: number;
  completedDate?: string;
  note?: string;
}

export async function transitionServiceRecord(
  recordId: string,
  input: TransitionInput,
  actor: AuthUser
) {
  return prisma.$transaction(async (tx) => {
    const record = await tx.serviceRecord.findUnique({
      where: { id: recordId },
      include: {
        vehicle: true,
        assignments: {
          include: {
            technician: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    if (!record) {
      throw new AppError(404, 'Service record not found.');
    }

    if (actor.role === Role.TECHNICIAN) {
      const isAssigned = record.assignments.some((a) => a.technicianId === actor.id);
      if (!isAssigned) {
        throw new AppError(
          403,
          'Access denied. Technicians can only update service records assigned to them.'
        );
      }
      if (input.technicianIds && input.technicianIds.length > 0) {
        throw new AppError(
          403,
          'Access denied. Only a fleet manager can assign or reassign technicians.'
        );
      }
    }

    const currentStatus = record.status;
    const { targetStatus } = input;

    if (currentStatus === targetStatus) {
      throw new AppError(
        400,
        `Service record is already in "${STATUS_LABELS[currentStatus]}" status.`
      );
    }

    const expectedNext = VALID_NEXT_STATUS[currentStatus];
    if (expectedNext !== targetStatus) {
      if (currentStatus === ServiceStatus.COMPLETED) {
        throw new AppError(
          400,
          `Cannot move a Completed service record to ${STATUS_LABELS[targetStatus]}. Completed services are final and cannot be reopened.`
        );
      }
      throw new AppError(
        400,
        `Illegal status transition: "${STATUS_LABELS[currentStatus]}" cannot move directly to "${STATUS_LABELS[targetStatus]}". Service records must progress in order: Due -> Booked -> In Service -> Completed (expected next: "${STATUS_LABELS[expectedNext!]}").`
      );
    }

    // DUE -> BOOKED
    if (currentStatus === ServiceStatus.DUE && targetStatus === ServiceStatus.BOOKED) {
      if (!input.bookedDate) {
        throw new AppError(
          400,
          'Booking a service requires a scheduled date (bookedDate).'
        );
      }

      const parsedBookedDate = new Date(input.bookedDate);
      if (Number.isNaN(parsedBookedDate.getTime())) {
        throw new AppError(400, 'Invalid scheduled date provided for booking.');
      }

      const newTechIds = Array.from(new Set(input.technicianIds ?? []));
      if (newTechIds.length > 0) {
        const validTechs = await tx.user.findMany({
          where: { id: { in: newTechIds }, role: Role.TECHNICIAN },
          select: { id: true, name: true },
        });
        if (validTechs.length !== newTechIds.length) {
          throw new AppError(
            400,
            'One or more selected users are not valid technicians.'
          );
        }

        const existingIds = new Set(record.assignments.map((a) => a.technicianId));
        for (const tech of validTechs) {
          if (!existingIds.has(tech.id)) {
            await tx.serviceAssignment.create({
              data: {
                serviceRecordId: record.id,
                technicianId: tech.id,
                assignedById: actor.id,
              },
            });
            await tx.serviceTimelineEvent.create({
              data: {
                serviceRecordId: record.id,
                type: TimelineEventType.TECHNICIAN_ASSIGNED,
                actorId: actor.id,
                newValue: tech.name,
                note: `Assigned ${tech.name} during booking.`,
              },
            });
          }
        }
      }

      const totalAssigned = await tx.serviceAssignment.count({
        where: { serviceRecordId: record.id },
      });

      if (totalAssigned === 0) {
        throw new AppError(
          400,
          'Booking a service requires at least one assigned technician.'
        );
      }

      const updated = await tx.serviceRecord.update({
        where: { id: record.id },
        data: {
          status: ServiceStatus.BOOKED,
          bookedDate: parsedBookedDate,
        },
      });

      await tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: record.id,
          type: TimelineEventType.STATUS_CHANGED,
          actorId: actor.id,
          oldValue: currentStatus,
          newValue: targetStatus,
          note:
            input.note?.trim() ||
            `Booked for ${parsedBookedDate.toISOString().slice(0, 10)}.`,
        },
      });

      return updated;
    }

    // BOOKED -> IN_SERVICE
    if (currentStatus === ServiceStatus.BOOKED && targetStatus === ServiceStatus.IN_SERVICE) {
      const startedAt = new Date();
      const updated = await tx.serviceRecord.update({
        where: { id: record.id },
        data: {
          status: ServiceStatus.IN_SERVICE,
          startedAt,
        },
      });

      await tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: record.id,
          type: TimelineEventType.STATUS_CHANGED,
          actorId: actor.id,
          oldValue: currentStatus,
          newValue: targetStatus,
          note: input.note?.trim() || 'Work started; vehicle is now in service.',
        },
      });

      return updated;
    }

    // IN_SERVICE -> COMPLETED
    if (currentStatus === ServiceStatus.IN_SERVICE && targetStatus === ServiceStatus.COMPLETED) {
      if (
        input.completedOdometer === undefined ||
        input.completedOdometer === null ||
        !Number.isFinite(input.completedOdometer) ||
        input.completedOdometer < 0
      ) {
        throw new AppError(
          400,
          'Completing a service requires a valid non-negative odometer reading (completedOdometer).'
        );
      }

      const completedOdometer = Math.round(input.completedOdometer);
      if (completedOdometer < record.vehicle.currentOdometer) {
        throw new AppError(
          400,
          `Completion odometer (${completedOdometer.toLocaleString()} km) cannot be lower than the vehicle's current recorded odometer (${record.vehicle.currentOdometer.toLocaleString()} km).`
        );
      }

      const completedAt = input.completedDate ? new Date(input.completedDate) : new Date();
      if (Number.isNaN(completedAt.getTime())) {
        throw new AppError(400, 'Invalid completion date provided.');
      }

      const updated = await tx.serviceRecord.update({
        where: { id: record.id },
        data: {
          status: ServiceStatus.COMPLETED,
          completedAt,
          completedOdometer,
        },
      });

      // Reset both date and mileage intervals from this service's date and odometer reading
      await tx.vehicle.update({
        where: { id: record.vehicleId },
        data: {
          currentOdometer: completedOdometer,
          lastServiceDate: completedAt,
          lastServiceOdometer: completedOdometer,
        },
      });

      await tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: record.id,
          type: TimelineEventType.STATUS_CHANGED,
          actorId: actor.id,
          oldValue: currentStatus,
          newValue: targetStatus,
          note:
            input.note?.trim() ||
            `Service completed at ${completedOdometer.toLocaleString()} km. Date and mileage intervals reset.`,
        },
      });

      // Re-evaluate in case vehicle somehow immediately meets a new threshold (unlikely, but consistent)
      await ensureDueRecordForVehicle(record.vehicleId, tx, actor.id);

      return updated;
    }

    throw new AppError(400, 'Unsupported service lifecycle transition.');
  });
}
