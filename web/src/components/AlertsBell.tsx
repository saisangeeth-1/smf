import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Gauge,
  WifiOff,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useFleetStore } from '../stores/fleetStore'
import type { AlertType } from '../utils/alerts'
import { formatRelativeAge } from '../utils/format'

interface AlertsBellProps {
  nowMs: number
}

const ALERT_ICON_MAP: Record<
  AlertType,
  { Icon: typeof AlertTriangle; colorClass: string }
> = {
  stale: { Icon: AlertTriangle, colorClass: 'text-orange-600' },
  offline: { Icon: WifiOff, colorClass: 'text-slate-600' },
  recovered: { Icon: CheckCircle2, colorClass: 'text-emerald-600' },
  overspeed: { Icon: Gauge, colorClass: 'text-red-600' },
}

export function AlertsBell({ nowMs }: AlertsBellProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const alerts = useFleetStore((state) => state.alerts)
  const serverOffsetMs = useFleetStore((state) => state.serverOffsetMs)
  const markAlertRead = useFleetStore((state) => state.markAlertRead)
  const markAllAlertsRead = useFleetStore((state) => state.markAllAlertsRead)
  const clearAlerts = useFleetStore((state) => state.clearAlerts)
  const selectBus = useFleetStore((state) => state.selectBus)

  const unreadCount = alerts.reduce((acc, a) => (a.read ? acc : acc + 1), 0)

  useEffect(() => {
    if (!open) {
      return
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (
        popoverRef.current &&
        target &&
        !popoverRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0 ? `Alerts (${unreadCount} unread)` : 'Alerts'
        }
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-brand-text transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold tabular-nums text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Alerts"
          className="absolute top-full right-0 z-30 mt-2 w-[calc(100vw-1.5rem)] max-w-sm rounded-xl border border-slate-200 bg-brand-card text-sm text-brand-text shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
            <h2 className="font-semibold text-brand-primary">Alerts</h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={markAllAlertsRead}
                disabled={unreadCount === 0}
                className="font-medium text-brand-accent hover:underline disabled:pointer-events-none disabled:opacity-40"
              >
                Mark all read
              </button>
              <span className="text-slate-300" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={clearAlerts}
                disabled={alerts.length === 0}
                className="font-medium text-slate-600 hover:underline disabled:pointer-events-none disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>

          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {alerts.length === 0 ? (
              <li className="p-5 text-center text-xs text-slate-500">
                No alerts yet
              </li>
            ) : (
              alerts.map((alert) => {
                const { Icon, colorClass } = ALERT_ICON_MAP[alert.type]
                const ageText = formatRelativeAge(
                  new Date(alert.time).toISOString(),
                  nowMs,
                  serverOffsetMs,
                )

                return (
                  <li key={alert.id}>
                    <button
                      type="button"
                      onClick={() => {
                        markAlertRead(alert.id)
                        selectBus(alert.bus_id)
                        setOpen(false)
                      }}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 ${
                        alert.read ? '' : 'bg-brand-accent/5'
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${colorClass}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-brand-text">
                          {alert.message}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                          {ageText}
                        </p>
                      </div>
                      {!alert.read && (
                        <span
                          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-accent"
                          aria-label="Unread"
                        />
                      )}
                    </button>
                  </li>
                )
              })
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
