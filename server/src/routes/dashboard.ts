import { Router } from 'express';
import { Role, ServiceStatus } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { isRecordOverdue, syncAllDueVehicles } from '../services/dueEvaluator.js';

const router = Router();

function startOfWeekUtc(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    await syncAllDueVehicles();

    const now = new Date();
    const currentWeekStart = startOfWeekUtc(now);
    const eightWeeksAgo = new Date(currentWeekStart.getTime() - 7 * 7 * 86_400_000);

    const isTech = req.user!.role === Role.TECHNICIAN;
    const recordScope = isTech
      ? { assignments: { some: { technicianId: req.user!.id } } }
      : {};

    const [activeRecords, allRecordsByStatus, completedLast8Weeks, technicians] =
      await Promise.all([
        prisma.serviceRecord.findMany({
          where: {
            ...recordScope,
            status: { in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE] },
            vehicle: { isArchived: false },
          },
          include: {
            vehicle: { select: { id: true, gracePeriodDays: true } },
          },
        }),
        prisma.serviceRecord.groupBy({
          by: ['status'],
          where: recordScope,
          _count: { _all: true },
        }),
        prisma.serviceRecord.findMany({
          where: {
            ...recordScope,
            status: ServiceStatus.COMPLETED,
            completedAt: { gte: eightWeeksAgo },
          },
          select: { completedAt: true },
        }),
        prisma.user.findMany({
          where: isTech ? { id: req.user!.id } : { role: Role.TECHNICIAN },
          select: {
            id: true,
            name: true,
            email: true,
            assignedServices: {
              select: {
                serviceRecord: {
                  select: { status: true },
                },
              },
            },
          },
          orderBy: { name: 'asc' },
        }),
      ]);

    const dueVehicleIds = new Set<string>();
    const inServiceVehicleIds = new Set<string>();
    const overdueVehicleIds = new Set<string>();

    for (const r of activeRecords) {
      if (r.status === ServiceStatus.DUE) {
        dueVehicleIds.add(r.vehicleId);
        if (isRecordOverdue(r.status, r.dueAt, r.vehicle.gracePeriodDays, now)) {
          overdueVehicleIds.add(r.vehicleId);
        }
      } else if (r.status === ServiceStatus.IN_SERVICE) {
        inServiceVehicleIds.add(r.vehicleId);
      }
    }

    const byStatus: Record<ServiceStatus, number> = {
      DUE: 0,
      BOOKED: 0,
      IN_SERVICE: 0,
      COMPLETED: 0,
    };
    for (const row of allRecordsByStatus) {
      byStatus[row.status] = row._count._all;
    }

    // Build 8 weekly buckets oldest -> newest
    const weeks: Array<{ weekStart: string; label: string; count: number }> = [];
    for (let i = 7; i >= 0; i--) {
      const ws = new Date(currentWeekStart.getTime() - i * 7 * 86_400_000);
      const label = ws.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
      weeks.push({
        weekStart: ws.toISOString().slice(0, 10),
        label,
        count: 0,
      });
    }

    let servicesCompletedThisWeek = 0;
    for (const r of completedLast8Weeks) {
      if (!r.completedAt) continue;
      const ws = startOfWeekUtc(r.completedAt).toISOString().slice(0, 10);
      const bucket = weeks.find((w) => w.weekStart === ws);
      if (bucket) {
        bucket.count += 1;
      }
      if (r.completedAt.getTime() >= currentWeekStart.getTime()) {
        servicesCompletedThisWeek += 1;
      }
    }

    const byTechnician = technicians.map((tech) => {
      const counts = {
        DUE: 0,
        BOOKED: 0,
        IN_SERVICE: 0,
        COMPLETED: 0,
        total: 0,
        active: 0,
      };
      for (const a of tech.assignedServices) {
        const s = a.serviceRecord.status;
        counts[s] += 1;
        counts.total += 1;
        if (s !== ServiceStatus.COMPLETED) {
          counts.active += 1;
        }
      }
      return {
        id: tech.id,
        name: tech.name,
        email: tech.email,
        ...counts,
      };
    });

    res.json({
      headlines: {
        vehiclesDue: dueVehicleIds.size,
        vehiclesInService: inServiceVehicleIds.size,
        servicesCompletedThisWeek,
        vehiclesOverdue: overdueVehicleIds.size,
      },
      byStatus,
      byTechnician,
      completedPerWeek: weeks,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
