import { Prisma, ServiceStatus, TimelineEventType, type Vehicle } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

const MS_PER_DAY = 86_400_000;

export interface DueEvaluation {
  nextDueDate: Date;
  nextDueOdometer: number;
  isDateDue: boolean;
  isMileageDue: boolean;
  isDue: boolean;
  triggeredAt: Date;
  reasonLabel: string;
}

export function evaluateVehicleDue(vehicle: Pick<
  Vehicle,
  | 'lastServiceDate'
  | 'lastServiceOdometer'
  | 'dateIntervalDays'
  | 'mileageIntervalKm'
  | 'currentOdometer'
>, now = new Date()): DueEvaluation {
  const nextDueDate = new Date(
    vehicle.lastServiceDate.getTime() + vehicle.dateIntervalDays * MS_PER_DAY
  );
  const nextDueOdometer = vehicle.lastServiceOdometer + vehicle.mileageIntervalKm;

  const isDateDue = now.getTime() >= nextDueDate.getTime();
  const isMileageDue = vehicle.currentOdometer >= nextDueOdometer;
  const isDue = isDateDue || isMileageDue;

  let triggeredAt = now;
  if (isDateDue && !isMileageDue) {
    triggeredAt = nextDueDate;
  } else if (isDateDue && isMileageDue) {
    triggeredAt = nextDueDate.getTime() < now.getTime() ? nextDueDate : now;
  }

  let reasonLabel = '';
  if (isDateDue && isMileageDue) {
    reasonLabel = `Date (${vehicle.dateIntervalDays}d) and mileage (${vehicle.mileageIntervalKm.toLocaleString()} km) intervals reached`;
  } else if (isDateDue) {
    reasonLabel = `Date interval (${vehicle.dateIntervalDays} days) reached`;
  } else if (isMileageDue) {
    reasonLabel = `Mileage interval (${vehicle.mileageIntervalKm.toLocaleString()} km) reached`;
  }

  return {
    nextDueDate,
    nextDueOdometer,
    isDateDue,
    isMileageDue,
    isDue,
    triggeredAt,
    reasonLabel,
  };
}

export function isRecordOverdue(
  status: ServiceStatus,
  dueAt: Date,
  gracePeriodDays: number,
  now = new Date()
): boolean {
  if (status !== ServiceStatus.DUE) {
    return false;
  }
  const overdueCutoff = dueAt.getTime() + gracePeriodDays * MS_PER_DAY;
  return now.getTime() > overdueCutoff;
}

export async function ensureDueRecordForVehicle(
  vehicleId: string,
  tx: Prisma.TransactionClient = prisma,
  actorId?: string
): Promise<boolean> {
  const vehicle = await tx.vehicle.findUnique({
    where: { id: vehicleId },
    include: {
      serviceRecords: {
        where: {
          status: {
            in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE],
          },
        },
        select: { id: true },
        take: 1,
      },
    },
  });

  if (!vehicle || vehicle.isArchived || vehicle.serviceRecords.length > 0) {
    return false;
  }

  const evaluation = evaluateVehicleDue(vehicle);
  if (!evaluation.isDue) {
    return false;
  }

  const description = `Scheduled maintenance (${evaluation.reasonLabel})`;

  await tx.serviceRecord.create({
    data: {
      vehicleId: vehicle.id,
      description,
      status: ServiceStatus.DUE,
      dueAt: evaluation.triggeredAt,
      createdById: actorId ?? null,
      timeline: {
        create: {
          type: TimelineEventType.CREATED,
          actorId: actorId ?? null,
          newValue: ServiceStatus.DUE,
          note: `Automatically flagged as Due: ${evaluation.reasonLabel} (odometer ${vehicle.currentOdometer.toLocaleString()} km).`,
        },
      },
    },
  });

  return true;
}

export async function syncAllDueVehicles(): Promise<number> {
  const now = new Date();
  const candidates = await prisma.vehicle.findMany({
    where: {
      isArchived: false,
      serviceRecords: {
        none: {
          status: {
            in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE],
          },
        },
      },
    },
  });

  let createdCount = 0;
  for (const vehicle of candidates) {
    const evaluation = evaluateVehicleDue(vehicle, now);
    if (!evaluation.isDue) {
      continue;
    }

    const created = await prisma.$transaction(async (tx) => {
      return ensureDueRecordForVehicle(vehicle.id, tx);
    });
    if (created) {
      createdCount += 1;
    }
  }

  return createdCount;
}
