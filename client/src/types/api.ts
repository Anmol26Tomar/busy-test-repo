export type Role = 'FLEET_MANAGER' | 'TECHNICIAN';

export type ServiceStatus = 'DUE' | 'BOOKED' | 'IN_SERVICE' | 'COMPLETED';

export type TimelineEventType =
  | 'CREATED'
  | 'STATUS_CHANGED'
  | 'TECHNICIAN_ASSIGNED'
  | 'TECHNICIAN_UNASSIGNED'
  | 'DESCRIPTION_UPDATED'
  | 'NOTE_ADDED'
  | 'ALERT_DISMISSED';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface TechnicianRef {
  id: string;
  name: string;
  email: string;
}

export interface Vehicle {
  id: string;
  registrationNumber: string;
  make: string;
  model: string;
  year: number | null;
  currentOdometer: number;
  dateIntervalDays: number;
  mileageIntervalKm: number;
  gracePeriodDays: number;
  lastServiceDate: string;
  lastServiceOdometer: number;
  isArchived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  nextDueDate: string;
  nextDueOdometer: number;
  isDue: boolean;
  isOverdue: boolean;
  activeServiceRecord?: {
    id: string;
    status: ServiceStatus;
    dueAt: string;
    bookedDate: string | null;
  } | null;
  serviceRecords?: ServiceRecord[];
}

export interface ServiceAssignment {
  id: string;
  serviceRecordId: string;
  technicianId: string;
  assignedAt: string;
  technician: TechnicianRef;
  assignedBy?: { id: string; name: string } | null;
}

export interface ServiceTimelineEvent {
  id: string;
  serviceRecordId: string;
  type: TimelineEventType;
  actorId: string | null;
  actor: (TechnicianRef & { role: Role }) | null;
  oldValue: string | null;
  newValue: string | null;
  note: string | null;
  createdAt: string;
}

export interface ServiceRecord {
  id: string;
  vehicleId: string;
  description: string;
  status: ServiceStatus;
  dueAt: string;
  bookedDate: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedOdometer: number | null;
  overdueAlertDismissedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue: boolean;
  vehicle: {
    id: string;
    registrationNumber: string;
    make: string;
    model: string;
    currentOdometer: number;
    gracePeriodDays: number;
    isArchived: boolean;
  };
  assignments: ServiceAssignment[];
  timeline?: ServiceTimelineEvent[];
}

export interface PaginatedServiceRecords {
  items: ServiceRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface DashboardData {
  headlines: {
    vehiclesDue: number;
    vehiclesInService: number;
    servicesCompletedThisWeek: number;
    vehiclesOverdue: number;
  };
  byStatus: Record<ServiceStatus, number>;
  byTechnician: Array<{
    id: string;
    name: string;
    email: string;
    DUE: number;
    BOOKED: number;
    IN_SERVICE: number;
    COMPLETED: number;
    total: number;
    active: number;
  }>;
  completedPerWeek: Array<{
    weekStart: string;
    label: string;
    count: number;
  }>;
}

export interface OverdueAlert {
  serviceRecordId: string;
  vehicleId: string;
  registrationNumber: string;
  make: string;
  model: string;
  currentOdometer: number;
  gracePeriodDays: number;
  description: string;
  dueAt: string;
  daysOverdue: number;
  assignments: TechnicianRef[];
}

export interface BulkOdometerReport {
  summary: {
    total: number;
    succeeded: number;
    rejected: number;
  };
  rows: Array<{
    rowNumber: number;
    registrationNumber: string;
    reading: number | string;
    status: 'SUCCESS' | 'REJECTED';
    reason?: string;
    previousOdometer?: number;
    newOdometer?: number;
    triggeredDueRecord?: boolean;
  }>;
}
