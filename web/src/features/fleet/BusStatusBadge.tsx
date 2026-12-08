import { Badge } from '../../components/ui/Badge'
import type { BusStatus } from '../../utils/status'

interface BusStatusBadgeProps {
  status: BusStatus
}

const STATUS_BADGE_MAP: Record<
  BusStatus,
  { label: string; className: string }
> = {
  moving: {
    label: 'Moving',
    className: 'bg-emerald-100 text-emerald-800',
  },
  stopped: {
    label: 'Stopped',
    className: 'bg-amber-100 text-amber-800',
  },
  stale: {
    label: 'Stale GPS',
    className: 'bg-orange-100 text-orange-800',
  },
  offline: {
    label: 'Offline',
    className: 'bg-slate-200 text-slate-700',
  },
}

export function BusStatusBadge({ status }: BusStatusBadgeProps) {
  const { label, className } = STATUS_BADGE_MAP[status]
  return <Badge className={className}>{label}</Badge>
}
