import { AlertTriangle, CircleDot, PauseCircle, WifiOff } from 'lucide-react'
import type { BusStatus } from '../../utils/status'

export const STATUS_BADGE_META: Record<
  BusStatus,
  {
    label: string
    dotClass: string
    className: string
    Icon: typeof CircleDot
  }
> = {
  moving: {
    label: 'Moving',
    dotClass: 'bg-emerald-600 dark:bg-emerald-400',
    className:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    Icon: CircleDot,
  },
  stopped: {
    label: 'Stopped',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    className:
      'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300',
    Icon: PauseCircle,
  },
  stale: {
    label: 'Stale GPS',
    dotClass: 'bg-orange-600 dark:bg-orange-400',
    className:
      'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300',
    Icon: AlertTriangle,
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-red-600 dark:bg-red-400',
    className:
      'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-300',
    Icon: WifiOff,
  },
}
