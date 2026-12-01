import bcrypt from 'bcryptjs';
import { PrismaClient, Role, ServiceStatus, TimelineEventType } from '@prisma/client';

const prisma = new PrismaClient();

const MS_PER_DAY = 86_400_000;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * MS_PER_DAY);
}

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * MS_PER_DAY);
}

async function main() {
  console.log('Seeding Fleet Maintenance database...');

  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.log('Database already contains users; skipping seed to preserve existing data.');
    return;
  }

  const managerPasswordHash = await bcrypt.hash('Manager123!', 10);
  const techPasswordHash = await bcrypt.hash('Tech123!', 10);

  const manager = await prisma.user.create({
    data: {
      name: 'Elena Rostova',
      email: 'manager@meridianfleet.com',
      passwordHash: managerPasswordHash,
      role: Role.FLEET_MANAGER,
    },
  });

  const marcus = await prisma.user.create({
    data: {
      name: 'Marcus Vance',
      email: 'marcus@meridianfleet.com',
      passwordHash: techPasswordHash,
      role: Role.TECHNICIAN,
    },
  });

  const priya = await prisma.user.create({
    data: {
      name: 'Priya Nair',
      email: 'priya@meridianfleet.com',
      passwordHash: techPasswordHash,
      role: Role.TECHNICIAN,
    },
  });

  const david = await prisma.user.create({
    data: {
      name: 'David Kim',
      email: 'david@meridianfleet.com',
      passwordHash: techPasswordHash,
      role: Role.TECHNICIAN,
    },
  });

  // 1. Overdue vehicle (date interval 90d, last serviced 104d ago -> due 14d ago -> overdue!)
  const v1 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-104-VAN',
      make: 'Ford',
      model: 'Transit 250',
      year: 2022,
      currentOdometer: 68420,
      dateIntervalDays: 90,
      mileageIntervalKm: 12000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(104),
      lastServiceOdometer: 58900,
    },
  });

  await prisma.serviceRecord.create({
    data: {
      vehicleId: v1.id,
      description: '90-day preventive inspection, oil & filter change, rear brake pad check',
      status: ServiceStatus.DUE,
      dueAt: daysAgo(14),
      createdById: manager.id,
      timeline: {
        create: [
          {
            type: TimelineEventType.CREATED,
            actorId: manager.id,
            newValue: ServiceStatus.DUE,
            note: 'Automatically flagged as Due: Date interval (90 days) reached.',
            createdAt: daysAgo(14),
          },
        ],
      },
    },
  });

  // 2. Overdue vehicle #2 (mileage + date reached 11 days ago)
  const v2 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-209-BOX',
      make: 'Isuzu',
      model: 'NPR HD',
      year: 2021,
      currentOdometer: 112600,
      dateIntervalDays: 120,
      mileageIntervalKm: 15000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(131),
      lastServiceOdometer: 97100,
    },
  });

  await prisma.serviceRecord.create({
    data: {
      vehicleId: v2.id,
      description: '15,000 km commercial drivetrain check, diesel particulate filter flush',
      status: ServiceStatus.DUE,
      dueAt: daysAgo(11),
      createdById: manager.id,
      assignments: {
        create: [{ technicianId: david.id, assignedById: manager.id }],
      },
      timeline: {
        create: [
          {
            type: TimelineEventType.CREATED,
            actorId: manager.id,
            newValue: ServiceStatus.DUE,
            note: 'Automatically flagged as Due: Date and mileage intervals reached.',
            createdAt: daysAgo(11),
          },
          {
            type: TimelineEventType.TECHNICIAN_ASSIGNED,
            actorId: manager.id,
            newValue: david.name,
            note: 'Assigned David Kim.',
            createdAt: daysAgo(9),
          },
        ],
      },
    },
  });

  // 3. Due (within grace period - 2 days ago)
  const v3 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-312-SPR',
      make: 'Mercedes-Benz',
      model: 'Sprinter 3500',
      year: 2023,
      currentOdometer: 54350,
      dateIntervalDays: 180,
      mileageIntervalKm: 15000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(140),
      lastServiceOdometer: 39200,
    },
  });

  await prisma.serviceRecord.create({
    data: {
      vehicleId: v3.id,
      description: 'Mileage interval service (15,000 km) & suspension bushing inspection',
      status: ServiceStatus.DUE,
      dueAt: daysAgo(2),
      createdById: manager.id,
      timeline: {
        create: [
          {
            type: TimelineEventType.CREATED,
            actorId: manager.id,
            newValue: ServiceStatus.DUE,
            note: 'Automatically flagged as Due: Mileage interval (15,000 km) reached.',
            createdAt: daysAgo(2),
          },
        ],
      },
    },
  });

  // 4. Booked vehicle
  const v4 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-418-VAN',
      make: 'RAM',
      model: 'ProMaster 2500',
      year: 2022,
      currentOdometer: 81900,
      dateIntervalDays: 90,
      mileageIntervalKm: 10000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(95),
      lastServiceOdometer: 71800,
    },
  });

  await prisma.serviceRecord.create({
    data: {
      vehicleId: v4.id,
      description: 'Scheduled 80k km transmission fluid service and tire rotation',
      status: ServiceStatus.BOOKED,
      dueAt: daysAgo(5),
      bookedDate: daysFromNow(2),
      createdById: manager.id,
      assignments: {
        create: [{ technicianId: marcus.id, assignedById: manager.id }],
      },
      timeline: {
        create: [
          {
            type: TimelineEventType.CREATED,
            actorId: manager.id,
            newValue: ServiceStatus.DUE,
            note: 'Automatically flagged as Due.',
            createdAt: daysAgo(5),
          },
          {
            type: TimelineEventType.TECHNICIAN_ASSIGNED,
            actorId: manager.id,
            newValue: marcus.name,
            note: 'Assigned Marcus Vance.',
            createdAt: daysAgo(4),
          },
          {
            type: TimelineEventType.STATUS_CHANGED,
            actorId: manager.id,
            oldValue: ServiceStatus.DUE,
            newValue: ServiceStatus.BOOKED,
            note: 'Booked for Bay 2.',
            createdAt: daysAgo(4),
          },
        ],
      },
    },
  });

  // 5. In Service vehicle (2 technicians assigned)
  const v5 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-502-TRK',
      make: 'Hino',
      model: '268A',
      year: 2020,
      currentOdometer: 146800,
      dateIntervalDays: 120,
      mileageIntervalKm: 20000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(124),
      lastServiceOdometer: 126500,
    },
  });

  await prisma.serviceRecord.create({
    data: {
      vehicleId: v5.id,
      description: 'Full air brake calibration, coolant flush, and liftgate hydraulics overhaul',
      status: ServiceStatus.IN_SERVICE,
      dueAt: daysAgo(6),
      bookedDate: daysAgo(1),
      startedAt: daysAgo(1),
      createdById: manager.id,
      assignments: {
        create: [
          { technicianId: marcus.id, assignedById: manager.id },
          { technicianId: priya.id, assignedById: manager.id },
        ],
      },
      timeline: {
        create: [
          {
            type: TimelineEventType.CREATED,
            actorId: manager.id,
            newValue: ServiceStatus.DUE,
            note: 'Service record created.',
            createdAt: daysAgo(6),
          },
          {
            type: TimelineEventType.TECHNICIAN_ASSIGNED,
            actorId: manager.id,
            newValue: marcus.name,
            note: 'Assigned Marcus Vance.',
            createdAt: daysAgo(5),
          },
          {
            type: TimelineEventType.TECHNICIAN_ASSIGNED,
            actorId: manager.id,
            newValue: priya.name,
            note: 'Assigned Priya Nair for liftgate hydraulics.',
            createdAt: daysAgo(5),
          },
          {
            type: TimelineEventType.STATUS_CHANGED,
            actorId: manager.id,
            oldValue: ServiceStatus.DUE,
            newValue: ServiceStatus.BOOKED,
            note: 'Scheduled for shop intake.',
            createdAt: daysAgo(5),
          },
          {
            type: TimelineEventType.STATUS_CHANGED,
            actorId: marcus.id,
            oldValue: ServiceStatus.BOOKED,
            newValue: ServiceStatus.IN_SERVICE,
            note: 'Vehicle on lift; brake drums removed for inspection.',
            createdAt: daysAgo(1),
          },
          {
            type: TimelineEventType.NOTE_ADDED,
            actorId: priya.id,
            note: 'Replaced high-pressure hydraulic hose on liftgate cylinder; testing seals.',
            createdAt: daysAgo(0),
          },
        ],
      },
    },
  });

  // 6-8: Healthy vehicles with completed services across the last 8 weeks
  const v6 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-615-VAN',
      make: 'Ford',
      model: 'E-Transit',
      year: 2024,
      currentOdometer: 22400,
      dateIntervalDays: 180,
      mileageIntervalKm: 16000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(2),
      lastServiceOdometer: 22100,
    },
  });

  const v7 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-721-BOX',
      make: 'Freightliner',
      model: 'M2 106',
      year: 2021,
      currentOdometer: 189400,
      dateIntervalDays: 90,
      mileageIntervalKm: 18000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(9),
      lastServiceOdometer: 188200,
    },
  });

  const v8 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-830-SPR',
      make: 'Mercedes-Benz',
      model: 'Sprinter 2500',
      year: 2023,
      currentOdometer: 44100,
      dateIntervalDays: 120,
      mileageIntervalKm: 15000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(21),
      lastServiceOdometer: 41900,
    },
  });

  // 9. Archived vehicle with historical record
  const v9 = await prisma.vehicle.create({
    data: {
      registrationNumber: 'FL-905-VAN',
      make: 'Chevrolet',
      model: 'Express 3500',
      year: 2018,
      currentOdometer: 231500,
      dateIntervalDays: 90,
      mileageIntervalKm: 10000,
      gracePeriodDays: 7,
      lastServiceDate: daysAgo(45),
      lastServiceOdometer: 231500,
      isArchived: true,
      archivedAt: daysAgo(30),
    },
  });

  // Historical completed records over last 8 weeks
  const historicalCompleted = [
    {
      vehicleId: v6.id,
      tech: priya,
      description: 'EV high-voltage battery thermal check & cabin air filter replacement',
      completedDaysAgo: 2,
      odometer: 22100,
    },
    {
      vehicleId: v7.id,
      tech: marcus,
      description: 'Routine 188k km engine oil, fuel filters, and steering linkage lube',
      completedDaysAgo: 9,
      odometer: 188200,
    },
    {
      vehicleId: v8.id,
      tech: david,
      description: '40k km A-service, wiper blades, and wheel alignment',
      completedDaysAgo: 21,
      odometer: 41900,
    },
    {
      vehicleId: v6.id,
      tech: priya,
      description: 'Pre-winter tire swap and brake fluid moisture test',
      completedDaysAgo: 29,
      odometer: 18400,
    },
    {
      vehicleId: v4.id,
      tech: marcus,
      description: '70k km oil & filter service and front rotor resurfacing',
      completedDaysAgo: 38,
      odometer: 71800,
    },
    {
      vehicleId: v9.id,
      tech: david,
      description: 'Decommissioning inspection prior to fleet retirement',
      completedDaysAgo: 45,
      odometer: 231500,
    },
    {
      vehicleId: v7.id,
      tech: marcus,
      description: 'Alternator belt replacement and battery load testing',
      completedDaysAgo: 51,
      odometer: 171200,
    },
  ];

  for (const item of historicalCompleted) {
    const completedAt = daysAgo(item.completedDaysAgo);
    const dueAt = daysAgo(item.completedDaysAgo + 5);
    const bookedDate = daysAgo(item.completedDaysAgo + 2);
    const startedAt = daysAgo(item.completedDaysAgo + 1);

    await prisma.serviceRecord.create({
      data: {
        vehicleId: item.vehicleId,
        description: item.description,
        status: ServiceStatus.COMPLETED,
        dueAt,
        bookedDate,
        startedAt,
        completedAt,
        completedOdometer: item.odometer,
        createdById: manager.id,
        assignments: {
          create: [{ technicianId: item.tech.id, assignedById: manager.id }],
        },
        timeline: {
          create: [
            {
              type: TimelineEventType.CREATED,
              actorId: manager.id,
              newValue: ServiceStatus.DUE,
              note: 'Service record created.',
              createdAt: dueAt,
            },
            {
              type: TimelineEventType.TECHNICIAN_ASSIGNED,
              actorId: manager.id,
              newValue: item.tech.name,
              note: `Assigned ${item.tech.name}.`,
              createdAt: bookedDate,
            },
            {
              type: TimelineEventType.STATUS_CHANGED,
              actorId: manager.id,
              oldValue: ServiceStatus.DUE,
              newValue: ServiceStatus.BOOKED,
              note: 'Booked for scheduled maintenance.',
              createdAt: bookedDate,
            },
            {
              type: TimelineEventType.STATUS_CHANGED,
              actorId: item.tech.id,
              oldValue: ServiceStatus.BOOKED,
              newValue: ServiceStatus.IN_SERVICE,
              note: 'Started service.',
              createdAt: startedAt,
            },
            {
              type: TimelineEventType.STATUS_CHANGED,
              actorId: item.tech.id,
              oldValue: ServiceStatus.IN_SERVICE,
              newValue: ServiceStatus.COMPLETED,
              note: `Completed at ${item.odometer.toLocaleString()} km.`,
              createdAt: completedAt,
            },
          ],
        },
      },
    });
  }

  console.log('Seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
