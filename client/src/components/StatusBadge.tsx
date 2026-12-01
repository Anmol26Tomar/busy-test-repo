import type { ServiceStatus } from '../types/api';

interface StatusBadgeProps {
  status: ServiceStatus;
  isOverdue?: boolean;
}

export function StatusBadge({ status, isOverdue }: StatusBadgeProps) {
  if (status === 'DUE' && isOverdue) {
    return (
      <span className="badge badge-overdue">
        <span className="badge-dot" />
        Overdue
      </span>
    );
  }

  switch (status) {
    case 'DUE':
      return (
        <span className="badge badge-due">
          <span className="badge-dot" />
          Due
        </span>
      );
    case 'BOOKED':
      return (
        <span className="badge badge-booked">
          <span className="badge-dot" />
          Booked
        </span>
      );
    case 'IN_SERVICE':
      return (
        <span className="badge badge-in-service">
          <span className="badge-dot" />
          In Service
        </span>
      );
    case 'COMPLETED':
      return (
        <span className="badge badge-completed">
          <span className="badge-dot" />
          Completed
        </span>
      );
  }
}
