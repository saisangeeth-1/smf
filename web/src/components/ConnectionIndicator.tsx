import {
  AlertTriangle,
  ChevronDown,
  Loader2,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useRef, useState } from 'react'
import type { ConnectionStatus } from '../services/FleetDataSource'
import { DemoControlsPopover } from './DemoControlsPopover'
import { Badge } from './ui/Badge'

interface ConnectionIndicatorProps {
  status: ConnectionStatus
  isMockMode: boolean
  feedStale?: boolean
}

const STATUS_STYLES: Record<
  ConnectionStatus,
  { label: string; className: string; Icon: typeof Radio; spin?: boolean }
> = {
  mock: {
    label: 'Mock feed',
    className:
      'bg-slate-100 text-brand-text border border-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700',
    Icon: Radio,
  },
  connecting: {
    label: 'Connecting',
    className:
      'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    Icon: Loader2,
    spin: true,
  },
  connected: {
    label: 'Connected',
    className:
      'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    Icon: Wifi,
  },
  reconnecting: {
    label: 'Reconnecting',
    className:
      'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    Icon: RefreshCw,
    spin: true,
  },
  disconnected: {
    label: 'Disconnected',
    className:
      'bg-red-50 text-red-800 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    Icon: WifiOff,
  },
}

export function ConnectionIndicator({
  status,
  isMockMode,
  feedStale = false,
}: ConnectionIndicatorProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const { label, className, Icon, spin } = STATUS_STYLES[status]

  if (!isMockMode) {
    return (
      <div className="flex items-center gap-1.5">
        {feedStale && (
          <Badge className="gap-1 border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Feed stale</span>
          </Badge>
        )}
        <Badge className={`gap-1.5 px-2.5 py-1 ${className}`}>
          <Icon
            className={`h-3.5 w-3.5 ${spin ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{label}</span>
        </Badge>
      </div>
    )
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors hover:bg-slate-200/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent dark:hover:bg-slate-700 ${className}`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown
          className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <DemoControlsPopover
          onClose={() => setOpen(false)}
          anchorRef={buttonRef}
        />
      )}
    </div>
  )
}
