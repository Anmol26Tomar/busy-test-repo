import { Router } from 'express';
import { Role, ServiceStatus, TimelineEventType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { isRecordOverdue, syncAllDueVehicles } from '../services/dueEvaluator.js';

const router = Router();

// List active (undismissed) overdue service alerts
router.get('/', requireAuth, async (req, res, next) => {
  try {
    await syncAllDueVehicles();

    const now = new Date();
    const dueRecords = await prisma.serviceRecord.findMany({
      where: {
        status: ServiceStatus.DUE,
        overdueAlertDismissedAt: null,
        vehicle: { isArchived: false },
        ...(req.user!.role === Role.TECHNICIAN
          ? { assignments: { some: { technicianId: req.user!.id } } }
          : {}),
      },
      include: {
        vehicle: {
          select: {
            id: true,
            registrationNumber: true,
            make: true,
            model: true,
            currentOdometer: true,
            gracePeriodDays: true,
          },
        },
        assignments: {
          include: {
            technician: { select: { id: true, name: true, email: true } },
          },
        },
      },
      orderBy: { dueAt: 'asc' },
    });

    const alerts = dueRecords
      .filter((r) => isRecordOverdue(r.status, r.dueAt, r.vehicle.gracePeriodDays, now))
      .map((r) => {
        const overdueSinceMs =
          now.getTime() - (r.dueAt.getTime() + r.vehicle.gracePeriodDays * 86_400_000);
        const daysOverdue = Math.max(1, Math.ceil(overdueSinceMs / 86_400_000));
        return {
          serviceRecordId: r.id,
          vehicleId: r.vehicle.id,
          registrationNumber: r.vehicle.registrationNumber,
          make: r.vehicle.make,
          model: r.vehicle.model,
          currentOdometer: r.vehicle.currentOdometer,
          gracePeriodDays: r.vehicle.gracePeriodDays,
          description: r.description,
          dueAt: r.dueAt,
          daysOverdue,
          assignments: r.assignments.map((a) => a.technician),
        };
      });

    res.json({
      count: alerts.length,
      alerts,
    });
  } catch (err) {
    next(err);
  }
});

// Dismiss overdue alert for a vehicle's current overdue service record (Fleet Manager only)
router.post(
  '/:serviceRecordId/dismiss',
  requireAuth,
  requireRole(Role.FLEET_MANAGER),
  async (req, res, next) => {
    try {
      const serviceRecordId = String(req.params.serviceRecordId);

      const record = await prisma.serviceRecord.findUnique({
        where: { id: serviceRecordId },
        include: { vehicle: true },
      });

      if (!record) {
        throw new AppError(404, 'Service record not found.');
      }

      if (!isRecordOverdue(record.status, record.dueAt, record.vehicle.gracePeriodDays)) {
        throw new AppError(400, 'This service record does not have an active overdue alert.');
      }

      if (record.overdueAlertDismissedAt) {
        res.json({ message: 'Alert was already dismissed for this service cycle.' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        await tx.serviceRecord.update({
          where: { id: serviceRecordId },
          data: {
            overdueAlertDismissedAt: new Date(),
            overdueAlertDismissedById: req.user!.id,
          },
        });

        await tx.serviceTimelineEvent.create({
          data: {
            serviceRecordId,
            type: TimelineEventType.ALERT_DISMISSED,
            actorId: req.user!.id,
            note: `Overdue alert dismissed for ${record.vehicle.registrationNumber} (current cycle).`,
          },
        });
      });

      res.json({ message: 'Overdue alert dismissed for this service cycle.' });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
