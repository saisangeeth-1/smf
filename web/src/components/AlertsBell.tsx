import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Gauge,
  WifiOff,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { popoverVariant, SPRING_SNAPPY } from '../motion/variants'
import { useFleetStore } from '../stores/fleetStore'
import type { AlertType } from '../utils/alerts'
import { formatRelativeAge } from '../utils/format'

interface AlertsBellProps {
  nowMs: number
  open?: boolean
  onOpenChange?: (open: boolean) => void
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

export function AlertsBell({
  nowMs,
  open: controlledOpen,
  onOpenChange,
}: AlertsBellProps) {
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const resolved = typeof next === 'function' ? next(open) : next
      if (!isControlled) {
        setInternalOpen(resolved)
      }
      onOpenChange?.(resolved)
    },
    [isControlled, onOpenChange, open],
  )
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
  }, [open, setOpen])

  return (
    <div className="relative">
      <motion.button
        whileTap={{ scale: 0.94 }}
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          unreadCount > 0 ? `Alerts (${unreadCount} unread)` : 'Alerts'
        }
        className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-brand-text transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.5, opacity: 0 }}
              transition={SPRING_SNAPPY}
              className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold tabular-nums text-white"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            ref={popoverRef}
            variants={popoverVariant}
            initial="hidden"
            animate="visible"
            exit="exit"
            style={{ transformOrigin: 'top right' }}
            role="dialog"
            aria-label="Alerts"
            className="fixed top-14 right-3 z-50 w-[calc(100vw-1.5rem)] max-w-sm rounded-xl border border-slate-200 bg-brand-card text-sm text-brand-text shadow-lg sm:absolute sm:top-full sm:right-0 sm:mt-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
            <h2 className="font-semibold text-brand-primary dark:text-emerald-400">Alerts</h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={markAllAlertsRead}
                disabled={unreadCount === 0}
                className="font-medium text-brand-accent hover:underline disabled:pointer-events-none disabled:text-slate-400 disabled:opacity-60 dark:text-blue-400 dark:disabled:text-slate-600"
              >
                Mark all read
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                |
              </span>
              <button
                type="button"
                onClick={clearAlerts}
                disabled={alerts.length === 0}
                className="font-medium text-slate-600 hover:underline disabled:pointer-events-none disabled:opacity-40 dark:text-slate-400"
              >
                Clear
              </button>
            </div>
          </div>

          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {alerts.length === 0 ? (
              <li className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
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
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70 ${
                        alert.read ? '' : 'bg-brand-accent/5 dark:bg-blue-500/10'
                      }`}
                    >
                      <Icon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${colorClass}`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-brand-text dark:text-slate-100">
                          {alert.message}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
