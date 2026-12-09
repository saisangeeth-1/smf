import { AlertTriangle, CircleDot, PauseCircle, WifiOff } from 'lucide-react'
import type { BusStatus } from '../../utils/status'

interface SummaryCardsProps {
  counts: Record<'total' | BusStatus, number>
  activeFilter: BusStatus | null
  onSelectFilter: (filter: BusStatus | null) => void
}

const TOP_ITEMS: Array<{
  key: 'total' | BusStatus
  label: string
  accentClass: string
  Icon?: typeof CircleDot
}> = [
  {
    key: 'total',
    label: 'Total',
    accentClass: 'text-brand-text dark:text-slate-100',
  },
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
]

const BOTTOM_ITEMS: Array<{
  key: BusStatus
  label: string
  accentClass: string
  Icon: typeof AlertTriangle
}> = [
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
  const renderCard = (
    key: 'total' | BusStatus,
    label: string,
    accentClass: string,
    Icon?: typeof CircleDot,
  ) => {
    const isActive =
      key === 'total' ? activeFilter === null : activeFilter === key

    const handleClick = () => {
      if (key === 'total') {
        onSelectFilter(null)
      } else {
        onSelectFilter(activeFilter === key ? null : key)
      }
    }

    return (
      <button
        key={key}
        type="button"
        onClick={handleClick}
        aria-pressed={isActive}
        className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
          isActive
            ? 'border-brand-primary bg-brand-primary/8 ring-1 ring-brand-primary dark:border-emerald-500 dark:bg-emerald-950/60 dark:ring-emerald-500'
            : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800'
        }`}
      >
        <div className="flex w-full items-center justify-between gap-1">
          <span className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {label}
          </span>
          {Icon && (
            <Icon className={`h-3 w-3 shrink-0 ${accentClass}`} aria-hidden="true" />
          )}
        </div>
        <span
          className={`mt-0.5 text-lg font-bold leading-tight tabular-nums ${accentClass}`}
        >
          {counts[key]}
        </span>
      </button>
    )
  }

  return (
    <section aria-label="Fleet summary" className="space-y-1.5">
      <div className="grid grid-cols-3 gap-1.5">
        {TOP_ITEMS.map(({ key, label, accentClass, Icon }) =>
          renderCard(key, label, accentClass, Icon),
        )}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {BOTTOM_ITEMS.map(({ key, label, accentClass, Icon }) =>
          renderCard(key, label, accentClass, Icon),
        )}
      </div>
    </section>
  )
}
