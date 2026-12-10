import {
  AlertTriangle,
  CircleDot,
  Layers,
  PauseCircle,
  WifiOff,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BusStatus } from '../../utils/status'

interface SummaryCardsProps {
  counts: Record<'total' | BusStatus, number>
  activeFilter: BusStatus | null
  onSelectFilter: (filter: BusStatus | null) => void
}

function RollingNumber({ value }: { value: number }) {
  const [displayValue, setDisplayValue] = useState(value)
  const displayRef = useRef(value)

  useEffect(() => {
    const startVal = displayRef.current
    if (startVal === value) {
      return
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) {
      displayRef.current = value
      const id = requestAnimationFrame(() => setDisplayValue(value))
      return () => cancelAnimationFrame(id)
    }

    const durationMs = 240
    const startTime = performance.now()
    let rafId = 0

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      const next = Math.round(startVal + (value - startVal) * eased)
      displayRef.current = next
      setDisplayValue(next)
      if (progress < 1) {
        rafId = requestAnimationFrame(tick)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [value])

  return <>{displayValue}</>
}

const STATUS_ITEMS: Array<{
  key: BusStatus
  label: string
  accentClass: string
  Icon: typeof CircleDot
}> = [
  {
    key: 'moving',
    label: 'Moving',
    accentClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: CircleDot,
  },
  {
    key: 'stopped',
    label: 'Stopped',
    accentClass: 'text-amber-700 dark:text-amber-400',
    Icon: PauseCircle,
  },
  {
    key: 'stale',
    label: 'Stale GPS',
    accentClass: 'text-orange-700 dark:text-orange-400',
    Icon: AlertTriangle,
  },
  {
    key: 'offline',
    label: 'Offline',
    accentClass: 'text-red-700 dark:text-red-400',
    Icon: WifiOff,
  },
]

export function SummaryCards({
  counts,
  activeFilter,
  onSelectFilter,
}: SummaryCardsProps) {
  const isTotalActive = activeFilter === null

  return (
    <div className="space-y-2">
      {/* Full-width Total fleet card */}
      <button
        type="button"
        onClick={() => onSelectFilter(null)}
        aria-pressed={isTotalActive}
        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
          isTotalActive
            ? 'border-brand-primary bg-brand-primary/8 ring-1 ring-brand-primary dark:border-emerald-500 dark:bg-emerald-950/60 dark:ring-emerald-500'
            : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
          <Layers
            className="h-3.5 w-3.5 text-brand-primary dark:text-emerald-400"
            aria-hidden="true"
          />
          <span>Total Fleet</span>
        </span>
        <span className="text-lg font-bold leading-tight tabular-nums text-brand-text dark:text-slate-100">
          <RollingNumber value={counts.total} />
        </span>
      </button>

      {/* Symmetric 2x2 status filter grid */}
      <div className="grid grid-cols-2 gap-2">
        {STATUS_ITEMS.map(({ key, label, accentClass, Icon }) => {
          const isActive = activeFilter === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectFilter(isActive ? null : key)}
              aria-pressed={isActive}
              className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
                isActive
                  ? 'border-brand-primary bg-brand-primary/8 ring-1 ring-brand-primary dark:border-emerald-500 dark:bg-emerald-950/60 dark:ring-emerald-500'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {label}
                </span>
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${accentClass}`}
                  aria-hidden="true"
                />
              </div>
              <span
                className={`mt-0.5 text-lg font-bold leading-tight tabular-nums ${accentClass}`}
              >
                <RollingNumber value={counts[key]} />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
