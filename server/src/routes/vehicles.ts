import { Router } from 'express';
import { z } from 'zod';
import { Role, ServiceStatus } from '@prisma/client';
import multer from 'multer';
import { parse } from 'csv-parse/sync';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import {
  ensureDueRecordForVehicle,
  evaluateVehicleDue,
  isRecordOverdue,
  syncAllDueVehicles,
} from '../services/dueEvaluator.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const createVehicleSchema = z.object({
  registrationNumber: z.string().trim().min(2).max(32),
  make: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(60),
  year: z.coerce.number().int().min(1980).max(2035).optional(),
  currentOdometer: z.coerce.number().int().min(0),
  dateIntervalDays: z.coerce.number().int().min(1).max(3650),
  mileageIntervalKm: z.coerce.number().int().min(100).max(500000),
  gracePeriodDays: z.coerce.number().int().min(1).max(90).default(7),
  lastServiceDate: z.string().optional(),
  lastServiceOdometer: z.coerce.number().int().min(0).optional(),
});

const updateVehicleSchema = z.object({
  registrationNumber: z.string().trim().min(2).max(32).optional(),
  make: z.string().trim().min(1).max(60).optional(),
  model: z.string().trim().min(1).max(60).optional(),
  year: z.coerce.number().int().min(1980).max(2035).nullable().optional(),
  currentOdometer: z.coerce.number().int().min(0).optional(),
  dateIntervalDays: z.coerce.number().int().min(1).max(3650).optional(),
  mileageIntervalKm: z.coerce.number().int().min(100).max(500000).optional(),
  gracePeriodDays: z.coerce.number().int().min(1).max(90).optional(),
});

function serializeVehicle(vehicle: {
  id: string;
  registrationNumber: string;
  make: string;
  model: string;
  year: number | null;
  currentOdometer: number;
  dateIntervalDays: number;
  mileageIntervalKm: number;
  gracePeriodDays: number;
  lastServiceDate: Date;
  lastServiceOdometer: number;
  isArchived: boolean;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  serviceRecords?: Array<{
    id: string;
    status: ServiceStatus;
    dueAt: Date;
    bookedDate: Date | null;
  }>;
}) {
  const evaluation = evaluateVehicleDue(vehicle);
  const activeRecord = vehicle.serviceRecords?.[0] ?? null;
  const overdue = activeRecord
    ? isRecordOverdue(activeRecord.status, activeRecord.dueAt, vehicle.gracePeriodDays)
    : false;

  return {
    ...vehicle,
    nextDueDate: evaluation.nextDueDate,
    nextDueOdometer: evaluation.nextDueOdometer,
    isDue: evaluation.isDue,
    isOverdue: overdue,
    activeServiceRecord: activeRecord,
  };
}

// List vehicles (fleet manager sees all; technician sees vehicles with records assigned to them)
router.get('/', requireAuth, async (req, res, next) => {
  try {
    await syncAllDueVehicles();

    const showArchived = req.query.archived === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const whereClause: Record<string, unknown> = {
      isArchived: showArchived,
    };

    if (req.user!.role === Role.TECHNICIAN) {
      whereClause.serviceRecords = {
        some: {
          assignments: {
            some: { technicianId: req.user!.id },
          },
        },
      };
    }

    if (search) {
      whereClause.OR = [
        { registrationNumber: { contains: search, mode: 'insensitive' } },
        { make: { contains: search, mode: 'insensitive' } },
        { model: { contains: search, mode: 'insensitive' } },
      ];
    }

    const vehicles = await prisma.vehicle.findMany({
      where: whereClause,
      orderBy: [{ isArchived: 'asc' }, { registrationNumber: 'asc' }],
      include: {
        serviceRecords: {
          where: {
            status: { in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE] },
          },
          select: { id: true, status: true, dueAt: true, bookedDate: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    res.json({
      vehicles: vehicles.map(serializeVehicle),
    });
  } catch (err) {
    next(err);
  }
});

// Get single vehicle + full service history
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    await ensureDueRecordForVehicle(String(req.params.id));

    const vehicle = await prisma.vehicle.findUnique({
      where: { id: String(req.params.id) },
      include: {
        serviceRecords: {
          where:
            req.user!.role === Role.TECHNICIAN
              ? { assignments: { some: { technicianId: req.user!.id } } }
              : undefined,
          orderBy: { createdAt: 'desc' },
          include: {
            assignments: {
              include: {
                technician: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
      },
    });

    if (!vehicle) {
      throw new AppError(404, 'Vehicle not found.');
    }

    if (req.user!.role === Role.TECHNICIAN && vehicle.serviceRecords.length === 0) {
      throw new AppError(
        403,
        'Access denied. You do not have any service records assigned on this vehicle.'
      );
    }

    const evaluation = evaluateVehicleDue(vehicle);
    const activeRecord = vehicle.serviceRecords.find(
      (r) =>
        r.status === ServiceStatus.DUE ||
        r.status === ServiceStatus.BOOKED ||
        r.status === ServiceStatus.IN_SERVICE
    );

    res.json({
      vehicle: {
        ...vehicle,
        nextDueDate: evaluation.nextDueDate,
        nextDueOdometer: evaluation.nextDueOdometer,
        isDue: evaluation.isDue,
        isOverdue: activeRecord
          ? isRecordOverdue(activeRecord.status, activeRecord.dueAt, vehicle.gracePeriodDays)
          : false,
      },
    });
  } catch (err) {
    next(err);
  }
});

// Create vehicle (Fleet Manager only)
router.post('/', requireAuth, requireRole(Role.FLEET_MANAGER), async (req, res, next) => {
  try {
    const data = createVehicleSchema.parse(req.body);
    const normalizedReg = data.registrationNumber.toUpperCase();
    const lastServiceDate = data.lastServiceDate ? new Date(data.lastServiceDate) : new Date();
    if (Number.isNaN(lastServiceDate.getTime())) {
      throw new AppError(400, 'Invalid lastServiceDate.');
    }

    const lastServiceOdometer = data.lastServiceOdometer ?? data.currentOdometer;
    if (lastServiceOdometer > data.currentOdometer) {
      throw new AppError(
        400,
        'Last service odometer cannot exceed current odometer reading.'
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const vehicle = await tx.vehicle.create({
        data: {
          registrationNumber: normalizedReg,
          make: data.make,
          model: data.model,
          year: data.year ?? null,
          currentOdometer: data.currentOdometer,
          dateIntervalDays: data.dateIntervalDays,
          mileageIntervalKm: data.mileageIntervalKm,
          gracePeriodDays: data.gracePeriodDays,
          lastServiceDate,
          lastServiceOdometer,
        },
      });

      await ensureDueRecordForVehicle(vehicle.id, tx, req.user!.id);

      return tx.vehicle.findUniqueOrThrow({
        where: { id: vehicle.id },
        include: {
          serviceRecords: {
            where: {
              status: { in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE] },
            },
            select: { id: true, status: true, dueAt: true, bookedDate: true },
            take: 1,
          },
        },
      });
    });

    res.status(201).json({ vehicle: serializeVehicle(created) });
  } catch (err) {
    next(err);
  }
});

// Update vehicle (Fleet Manager only)
router.patch('/:id', requireAuth, requireRole(Role.FLEET_MANAGER), async (req, res, next) => {
  try {
    const data = updateVehicleSchema.parse(req.body);
    const vehicleId = String(req.params.id);

    const existing = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
    if (!existing) {
      throw new AppError(404, 'Vehicle not found.');
    }

    if (
      data.currentOdometer !== undefined &&
      data.currentOdometer < existing.currentOdometer
    ) {
      throw new AppError(
        400,
        `Odometer reading (${data.currentOdometer.toLocaleString()} km) cannot be lower than the vehicle's most recently recorded reading (${existing.currentOdometer.toLocaleString()} km).`
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.vehicle.update({
        where: { id: vehicleId },
        data: {
          ...(data.registrationNumber !== undefined
            ? { registrationNumber: data.registrationNumber.toUpperCase() }
            : {}),
          ...(data.make !== undefined ? { make: data.make } : {}),
          ...(data.model !== undefined ? { model: data.model } : {}),
          ...(data.year !== undefined ? { year: data.year } : {}),
          ...(data.currentOdometer !== undefined ? { currentOdometer: data.currentOdometer } : {}),
          ...(data.dateIntervalDays !== undefined
            ? { dateIntervalDays: data.dateIntervalDays }
            : {}),
          ...(data.mileageIntervalKm !== undefined
            ? { mileageIntervalKm: data.mileageIntervalKm }
            : {}),
          ...(data.gracePeriodDays !== undefined ? { gracePeriodDays: data.gracePeriodDays } : {}),
        },
      });

      await ensureDueRecordForVehicle(vehicleId, tx, req.user!.id);

      return tx.vehicle.findUniqueOrThrow({
        where: { id: vehicleId },
        include: {
          serviceRecords: {
            where: {
              status: { in: [ServiceStatus.DUE, ServiceStatus.BOOKED, ServiceStatus.IN_SERVICE] },
            },
            select: { id: true, status: true, dueAt: true, bookedDate: true },
            take: 1,
          },
        },
      });
    });

    res.json({ vehicle: serializeVehicle(updated) });
  } catch (err) {
    next(err);
  }
});

// Archive vehicle (Fleet Manager only)
router.patch('/:id/archive', requireAuth, requireRole(Role.FLEET_MANAGER), async (req, res, next) => {
  try {
    const vehicle = await prisma.vehicle.update({
      where: { id: String(req.params.id) },
      data: { isArchived: true, archivedAt: new Date() },
    });
    res.json({ vehicle: serializeVehicle(vehicle) });
  } catch (err) {
    next(err);
  }
});

// Restore archived vehicle (Fleet Manager only)
router.patch('/:id/restore', requireAuth, requireRole(Role.FLEET_MANAGER), async (req, res, next) => {
  try {
    const vehicleId = String(req.params.id);
    const vehicle = await prisma.$transaction(async (tx) => {
      const restored = await tx.vehicle.update({
        where: { id: vehicleId },
        data: { isArchived: false, archivedAt: null },
      });
      await ensureDueRecordForVehicle(vehicleId, tx, req.user!.id);
      return restored;
    });
    res.json({ vehicle: serializeVehicle(vehicle) });
  } catch (err) {
    next(err);
  }
});

// Bulk CSV odometer update (Fleet Manager only)
router.post(
  '/bulk-odometer',
  requireAuth,
  requireRole(Role.FLEET_MANAGER),
  upload.single('file'),
  async (req, res, next) => {
    try {
      const csvContent = req.file
        ? req.file.buffer.toString('utf8')
        : typeof req.body?.csv === 'string'
        ? req.body.csv
        : null;

      if (!csvContent || !csvContent.trim()) {
        throw new AppError(400, 'Please upload a non-empty CSV file.');
      }

      let rows: Array<Record<string, string>>;
      try {
        rows = parse(csvContent, {
          columns: (headers: string[]) => headers.map((h) => h.trim().toLowerCase()),
          skip_empty_lines: true,
          trim: true,
        });
      } catch {
        throw new AppError(400, 'Unable to parse CSV file. Verify column headers and formatting.');
      }

      if (rows.length === 0) {
        throw new AppError(400, 'CSV file contains headers but no data rows.');
      }

      interface RowReport {
        rowNumber: number;
        registrationNumber: string;
        reading: number | string;
        status: 'SUCCESS' | 'REJECTED';
        reason?: string;
        previousOdometer?: number;
        newOdometer?: number;
        triggeredDueRecord?: boolean;
      }

      const report: RowReport[] = [];

      for (let index = 0; index < rows.length; index++) {
        const raw = rows[index];
        const rowNumber = index + 2; // 1-indexed + header row

        const rawReg =
          raw.registrationnumber ??
          raw.registration_number ??
          raw.registration ??
          raw.reg ??
          raw.vehicle ??
          raw.plate ??
          '';

        const rawReading =
          raw.odometer ??
          raw.reading ??
          raw.currentodometer ??
          raw.current_odometer ??
          raw.mileage ??
          '';

        const registrationNumber = rawReg.trim().toUpperCase();
        if (!registrationNumber) {
          report.push({
            rowNumber,
            registrationNumber: '(missing)',
            reading: rawReading,
            status: 'REJECTED',
            reason: 'Missing vehicle registration identifier.',
          });
          continue;
        }

        const parsedReading = Number(rawReading.replace(/,/g, ''));
        if (!rawReading || !Number.isFinite(parsedReading) || !Number.isInteger(parsedReading) || parsedReading < 0) {
          report.push({
            rowNumber,
            registrationNumber,
            reading: rawReading,
            status: 'REJECTED',
            reason: `Invalid odometer reading "${rawReading}". Must be a non-negative whole number.`,
          });
          continue;
        }

        const vehicle = await prisma.vehicle.findUnique({
          where: { registrationNumber },
        });

        if (!vehicle) {
          report.push({
            rowNumber,
            registrationNumber,
            reading: parsedReading,
            status: 'REJECTED',
            reason: `Vehicle "${registrationNumber}" not found.`,
          });
          continue;
        }

        if (parsedReading < vehicle.currentOdometer) {
          report.push({
            rowNumber,
            registrationNumber,
            reading: parsedReading,
            status: 'REJECTED',
            previousOdometer: vehicle.currentOdometer,
            reason: `Reading (${parsedReading.toLocaleString()} km) is lower than the most recently recorded odometer (${vehicle.currentOdometer.toLocaleString()} km).`,
          });
          continue;
        }

        const result = await prisma.$transaction(async (tx) => {
          await tx.vehicle.update({
            where: { id: vehicle.id },
            data: { currentOdometer: parsedReading },
          });
          const triggeredDue = await ensureDueRecordForVehicle(vehicle.id, tx, req.user!.id);
          return { triggeredDue };
        });

        report.push({
          rowNumber,
          registrationNumber,
          reading: parsedReading,
          status: 'SUCCESS',
          previousOdometer: vehicle.currentOdometer,
          newOdometer: parsedReading,
          triggeredDueRecord: result.triggeredDue,
        });
      }

      const succeeded = report.filter((r) => r.status === 'SUCCESS').length;
      const rejected = report.length - succeeded;

      res.json({
        summary: {
          total: report.length,
          succeeded,
          rejected,
        },
        rows: report,
      });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
