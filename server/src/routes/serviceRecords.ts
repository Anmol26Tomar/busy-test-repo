import { Router } from 'express';
import { z } from 'zod';
import { Prisma, Role, ServiceStatus, TimelineEventType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { isRecordOverdue, syncAllDueVehicles } from '../services/dueEvaluator.js';
import { transitionServiceRecord } from '../services/lifecycle.js';

const router = Router();

const createRecordSchema = z.object({
  vehicleId: z.string().min(1, 'Vehicle is required.'),
  description: z.string().trim().min(3, 'Description must be at least 3 characters.').max(1000),
  dueAt: z.string().optional(),
  technicianIds: z.array(z.string()).optional(),
});

const updateDescriptionSchema = z.object({
  description: z.string().trim().min(3, 'Description must be at least 3 characters.').max(1000),
});

const transitionSchema = z.object({
  targetStatus: z.nativeEnum(ServiceStatus),
  bookedDate: z.string().optional(),
  technicianIds: z.array(z.string()).optional(),
  completedOdometer: z.coerce.number().int().min(0).optional(),
  completedDate: z.string().optional(),
  note: z.string().trim().max(500).optional(),
});

const syncAssignmentsSchema = z.object({
  technicianIds: z.array(z.string()),
});

const addNoteSchema = z.object({
  note: z.string().trim().min(1, 'Note cannot be empty.').max(1000),
});

function buildCsvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// Server-side search, filter, sort, pagination
router.get('/', requireAuth, async (req, res, next) => {
  try {
    await syncAllDueVehicles();

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const vehicleId = typeof req.query.vehicleId === 'string' ? req.query.vehicleId.trim() : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const technicianId =
      typeof req.query.technicianId === 'string' ? req.query.technicianId.trim() : '';
    const overdueOnly = req.query.overdueOnly === 'true';

    const sortByRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'updatedAt';
    const sortOrderRaw = req.query.sortOrder === 'asc' ? 'asc' : 'desc';

    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.pageSize || '15'), 10) || 15)
    );

    const where: Prisma.ServiceRecordWhereInput = {};

    if (req.user!.role === Role.TECHNICIAN) {
      where.assignments = {
        some: { technicianId: req.user!.id },
      };
    } else if (technicianId) {
      where.assignments = {
        some: { technicianId },
      };
    }

    if (search) {
      where.description = { contains: search, mode: 'insensitive' };
    }

    if (vehicleId) {
      where.vehicleId = vehicleId;
    }

    if (
      statusParam &&
      Object.values(ServiceStatus).includes(statusParam as ServiceStatus)
    ) {
      where.status = statusParam as ServiceStatus;
    }

    if (overdueOnly) {
      // Filter DUE records where vehicle gracePeriodDays has elapsed
      // Using standard default or per-vehicle grace period via raw condition or exact cutoff
      // Since gracePeriodDays lives on Vehicle, let's fetch candidates if overdueOnly or use raw SQL ID filter
      const overdueRows = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT sr.id
        FROM "ServiceRecord" sr
        JOIN "Vehicle" v ON v.id = sr."vehicleId"
        WHERE sr.status = 'DUE'
          AND v."isArchived" = false
          AND NOW() > sr."dueAt" + (v."gracePeriodDays" * INTERVAL '1 day')
      `;
      where.id = { in: overdueRows.map((r) => r.id) };
    }

    let orderBy: Prisma.ServiceRecordOrderByWithRelationInput;
    switch (sortByRaw) {
      case 'bookedDate':
        orderBy = { bookedDate: sortOrderRaw };
        break;
      case 'status':
        orderBy = { status: sortOrderRaw };
        break;
      case 'dueAt':
        orderBy = { dueAt: sortOrderRaw };
        break;
      case 'createdAt':
        orderBy = { createdAt: sortOrderRaw };
        break;
      case 'updatedAt':
      default:
        orderBy = { updatedAt: sortOrderRaw };
        break;
    }

    const [total, records] = await Promise.all([
      prisma.serviceRecord.count({ where }),
      prisma.serviceRecord.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          vehicle: {
            select: {
              id: true,
              registrationNumber: true,
              make: true,
              model: true,
              currentOdometer: true,
              gracePeriodDays: true,
              isArchived: true,
            },
          },
          assignments: {
            include: {
              technician: { select: { id: true, name: true, email: true } },
            },
            orderBy: { assignedAt: 'asc' },
          },
        },
      }),
    ]);

    const now = new Date();
    const items = records.map((record) => ({
      ...record,
      isOverdue: isRecordOverdue(record.status, record.dueAt, record.vehicle.gracePeriodDays, now),
    }));

    res.json({
      items,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    next(err);
  }
});

// Export visible service history as CSV
router.get('/export', requireAuth, async (req, res, next) => {
  try {
    await syncAllDueVehicles();

    const where: Prisma.ServiceRecordWhereInput =
      req.user!.role === Role.TECHNICIAN
        ? { assignments: { some: { technicianId: req.user!.id } } }
        : {};

    const records = await prisma.serviceRecord.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: {
        vehicle: {
          select: {
            registrationNumber: true,
            make: true,
            model: true,
            gracePeriodDays: true,
          },
        },
        assignments: {
          include: {
            technician: { select: { name: true, email: true } },
          },
        },
      },
    });

    const headers = [
      'Service Record ID',
      'Vehicle Registration',
      'Vehicle Make/Model',
      'Description',
      'Status',
      'Overdue',
      'Due Date',
      'Scheduled Date',
      'Started At',
      'Completed At',
      'Completed Odometer (km)',
      'Assigned Technicians',
      'Created At',
      'Last Updated At',
    ];

    const now = new Date();
    const csvLines = [headers.join(',')];

    for (const r of records) {
      const overdue = isRecordOverdue(r.status, r.dueAt, r.vehicle.gracePeriodDays, now);
      const techs = r.assignments.map((a) => `${a.technician.name} (${a.technician.email})`).join('; ');
      csvLines.push(
        [
          buildCsvCell(r.id),
          buildCsvCell(r.vehicle.registrationNumber),
          buildCsvCell(`${r.vehicle.make} ${r.vehicle.model}`),
          buildCsvCell(r.description),
          buildCsvCell(r.status),
          buildCsvCell(overdue ? 'YES' : 'NO'),
          buildCsvCell(r.dueAt.toISOString()),
          buildCsvCell(r.bookedDate ? r.bookedDate.toISOString() : ''),
          buildCsvCell(r.startedAt ? r.startedAt.toISOString() : ''),
          buildCsvCell(r.completedAt ? r.completedAt.toISOString() : ''),
          buildCsvCell(r.completedOdometer ?? ''),
          buildCsvCell(techs),
          buildCsvCell(r.createdAt.toISOString()),
          buildCsvCell(r.updatedAt.toISOString()),
        ].join(',')
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fleet-service-history.csv"');
    res.send(csvLines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

// Get single service record with immutable timeline
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const record = await prisma.serviceRecord.findUnique({
      where: { id: String(req.params.id) },
      include: {
        vehicle: true,
        assignments: {
          include: {
            technician: { select: { id: true, name: true, email: true } },
            assignedBy: { select: { id: true, name: true } },
          },
          orderBy: { assignedAt: 'asc' },
        },
        timeline: {
          include: {
            actor: { select: { id: true, name: true, email: true, role: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!record) {
      throw new AppError(404, 'Service record not found.');
    }

    if (req.user!.role === Role.TECHNICIAN) {
      const assigned = record.assignments.some((a) => a.technicianId === req.user!.id);
      if (!assigned) {
        throw new AppError(
          403,
          'Access denied. You are not assigned to this service record.'
        );
      }
    }

    res.json({
      record: {
        ...record,
        isOverdue: isRecordOverdue(record.status, record.dueAt, record.vehicle.gracePeriodDays),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Create a service record (Fleet Manager only)
router.post('/', requireAuth, requireRole(Role.FLEET_MANAGER), async (req, res, next) => {
  try {
    const data = createRecordSchema.parse(req.body);

    const vehicle = await prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
    if (!vehicle) {
      throw new AppError(404, 'Vehicle not found.');
    }
    if (vehicle.isArchived) {
      throw new AppError(400, 'Cannot create a new service record for an archived vehicle.');
    }

    const dueAt = data.dueAt ? new Date(data.dueAt) : new Date();
    if (Number.isNaN(dueAt.getTime())) {
      throw new AppError(400, 'Invalid dueAt date.');
    }

    const techIds = Array.from(new Set(data.technicianIds ?? []));
    const technicians =
      techIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: techIds }, role: Role.TECHNICIAN },
            select: { id: true, name: true },
          })
        : [];

    if (technicians.length !== techIds.length) {
      throw new AppError(400, 'One or more selected technicians were not found.');
    }

    const created = await prisma.$transaction(async (tx) => {
      const rec = await tx.serviceRecord.create({
        data: {
          vehicleId: vehicle.id,
          description: data.description,
          status: ServiceStatus.DUE,
          dueAt,
          createdById: req.user!.id,
        },
      });

      await tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: rec.id,
          type: TimelineEventType.CREATED,
          actorId: req.user!.id,
          newValue: ServiceStatus.DUE,
          note: `Service record created: "${data.description}".`,
        },
      });

      for (const tech of technicians) {
        await tx.serviceAssignment.create({
          data: {
            serviceRecordId: rec.id,
            technicianId: tech.id,
            assignedById: req.user!.id,
          },
        });
        await tx.serviceTimelineEvent.create({
          data: {
            serviceRecordId: rec.id,
            type: TimelineEventType.TECHNICIAN_ASSIGNED,
            actorId: req.user!.id,
            newValue: tech.name,
            note: `Assigned technician ${tech.name}.`,
          },
        });
      }

      return tx.serviceRecord.findUniqueOrThrow({
        where: { id: rec.id },
        include: {
          vehicle: true,
          assignments: {
            include: { technician: { select: { id: true, name: true, email: true } } },
          },
        },
      });
    });

    res.status(201).json({ record: created });
  } catch (err) {
    next(err);
  }
});

// Update work description (Fleet Manager OR assigned Technician)
router.patch('/:id', requireAuth, async (req, res, next) => {
  try {
    const data = updateDescriptionSchema.parse(req.body);
    const recordId = String(req.params.id);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.serviceRecord.findUnique({
        where: { id: recordId },
        include: { assignments: true },
      });

      if (!existing) {
        throw new AppError(404, 'Service record not found.');
      }

      if (req.user!.role === Role.TECHNICIAN) {
        const isAssigned = existing.assignments.some((a) => a.technicianId === req.user!.id);
        if (!isAssigned) {
          throw new AppError(
            403,
            'Access denied. You can only update descriptions on service records assigned to you.'
          );
        }
      }

      if (existing.description === data.description) {
        return existing;
      }

      const nextRecord = await tx.serviceRecord.update({
        where: { id: recordId },
        data: { description: data.description },
      });

      await tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: recordId,
          type: TimelineEventType.DESCRIPTION_UPDATED,
          actorId: req.user!.id,
          oldValue: existing.description,
          newValue: data.description,
          note: 'Work description updated.',
        },
      });

      return nextRecord;
    });

    res.json({ record: updated });
  } catch (err) {
    next(err);
  }
});

// Lifecycle transition endpoint (Due -> Booked -> In Service -> Completed)
router.post('/:id/transition', requireAuth, async (req, res, next) => {
  try {
    const data = transitionSchema.parse(req.body);
    const updated = await transitionServiceRecord(String(req.params.id), data, req.user!);
    res.json({ record: updated });
  } catch (err) {
    next(err);
  }
});

// Sync technician assignments (Fleet Manager ONLY)
router.put(
  '/:id/assignments',
  requireAuth,
  requireRole(Role.FLEET_MANAGER),
  async (req, res, next) => {
    try {
      const { technicianIds } = syncAssignmentsSchema.parse(req.body);
      const uniqueIds = Array.from(new Set(technicianIds));
      const recordId = String(req.params.id);

      const result = await prisma.$transaction(async (tx) => {
        const record = await tx.serviceRecord.findUnique({
          where: { id: recordId },
          include: {
            assignments: {
              include: { technician: { select: { id: true, name: true } } },
            },
          },
        });

        if (!record) {
          throw new AppError(404, 'Service record not found.');
        }

        const validTechs =
          uniqueIds.length > 0
            ? await tx.user.findMany({
                where: { id: { in: uniqueIds }, role: Role.TECHNICIAN },
                select: { id: true, name: true },
              })
            : [];

        if (validTechs.length !== uniqueIds.length) {
          throw new AppError(400, 'One or more selected users are not valid technicians.');
        }

        const currentMap = new Map(
          record.assignments.map((a) => [a.technicianId, a.technician.name])
        );
        const nextSet = new Set(uniqueIds);

        // Unassign removed technicians
        for (const [techId, techName] of currentMap.entries()) {
          if (!nextSet.has(techId)) {
            await tx.serviceAssignment.delete({
              where: {
                serviceRecordId_technicianId: {
                  serviceRecordId: recordId,
                  technicianId: techId,
                },
              },
            });
            await tx.serviceTimelineEvent.create({
              data: {
                serviceRecordId: recordId,
                type: TimelineEventType.TECHNICIAN_UNASSIGNED,
                actorId: req.user!.id,
                oldValue: techName,
                note: `Unassigned ${techName}.`,
              },
            });
          }
        }

        // Assign added technicians
        for (const tech of validTechs) {
          if (!currentMap.has(tech.id)) {
            await tx.serviceAssignment.create({
              data: {
                serviceRecordId: recordId,
                technicianId: tech.id,
                assignedById: req.user!.id,
              },
            });
            await tx.serviceTimelineEvent.create({
              data: {
                serviceRecordId: recordId,
                type: TimelineEventType.TECHNICIAN_ASSIGNED,
                actorId: req.user!.id,
                newValue: tech.name,
                note: `Assigned ${tech.name}.`,
              },
            });
          }
        }

        return tx.serviceRecord.findUniqueOrThrow({
          where: { id: recordId },
          include: {
            assignments: {
              include: { technician: { select: { id: true, name: true, email: true } } },
              orderBy: { assignedAt: 'asc' },
            },
          },
        });
      });

      res.json({ record: result });
    } catch (err) {
      next(err);
    }
  }
);

// Append immutable note to timeline (Fleet Manager OR assigned Technician)
router.post('/:id/notes', requireAuth, async (req, res, next) => {
  try {
    const { note } = addNoteSchema.parse(req.body);
    const recordId = String(req.params.id);

    const event = await prisma.$transaction(async (tx) => {
      const record = await tx.serviceRecord.findUnique({
        where: { id: recordId },
        include: { assignments: true },
      });

      if (!record) {
        throw new AppError(404, 'Service record not found.');
      }

      if (req.user!.role === Role.TECHNICIAN) {
        const isAssigned = record.assignments.some((a) => a.technicianId === req.user!.id);
        if (!isAssigned) {
          throw new AppError(
            403,
            'Access denied. You can only leave notes on service records assigned to you.'
          );
        }
      }

      return tx.serviceTimelineEvent.create({
        data: {
          serviceRecordId: recordId,
          type: TimelineEventType.NOTE_ADDED,
          actorId: req.user!.id,
          note,
        },
        include: {
          actor: { select: { id: true, name: true, email: true, role: true } },
        },
      });
    });

    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

export default router;
