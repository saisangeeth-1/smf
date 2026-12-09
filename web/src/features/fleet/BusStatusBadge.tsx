import { Badge } from '../../components/ui/Badge'
import type { BusStatus } from '../../utils/status'
import { STATUS_BADGE_META } from './statusMeta'

interface BusStatusBadgeProps {
  status: BusStatus
  compact?: boolean
}

export function BusStatusBadge({
  status,
  compact = false,
}: BusStatusBadgeProps) {
  const { label, className, Icon } = STATUS_BADGE_META[status]
  return (
    <Badge
      className={`gap-1 ${compact ? 'px-1.5 py-0.5 text-[10px]' : ''} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Badge>
  )
}
