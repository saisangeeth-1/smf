import { Radio, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import type { ConnectionStatus } from '../services/FleetDataSource'
import { Badge } from './ui/Badge'

interface ConnectionIndicatorProps {
  status: ConnectionStatus
}

const STATUS_STYLES: Record<
  ConnectionStatus,
  { label: string; className: string; Icon: typeof Radio }
> = {
  mock: {
    label: 'Mock feed',
    className: 'bg-brand-primary/10 text-brand-primary border border-brand-primary/20',
    Icon: Radio,
  },
  connected: {
    label: 'Connected',
    className: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    Icon: Wifi,
  },
  reconnecting: {
    label: 'Reconnecting',
    className: 'bg-amber-50 text-amber-800 border border-amber-200',
    Icon: RefreshCw,
  },
  disconnected: {
    label: 'Disconnected',
    className: 'bg-red-50 text-red-800 border border-red-200',
    Icon: WifiOff,
  },
}

export function ConnectionIndicator({ status }: ConnectionIndicatorProps) {
  const { label, className, Icon } = STATUS_STYLES[status]

  return (
    <Badge className={`gap-1.5 px-2.5 py-1 ${className}`}>
      <Icon
        className={`h-3.5 w-3.5 ${status === 'reconnecting' ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </Badge>
  )
}
