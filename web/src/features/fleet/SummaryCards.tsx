import type { BusStatus } from '../../utils/status'

interface SummaryCardsProps {
  counts: Record<'total' | BusStatus, number>
  activeFilter: BusStatus | null
  onSelectFilter: (filter: BusStatus | null) => void
}

const ITEMS: Array<{
  key: 'total' | BusStatus
  label: string
  accentClass: string
}> = [
  { key: 'total', label: 'Total Buses', accentClass: 'text-brand-primary' },
  { key: 'moving', label: 'Moving', accentClass: 'text-emerald-700' },
  { key: 'stopped', label: 'Stopped', accentClass: 'text-amber-700' },
  { key: 'stale', label: 'Stale GPS', accentClass: 'text-orange-700' },
  { key: 'offline', label: 'Offline', accentClass: 'text-slate-600' },
]

export function SummaryCards({
  counts,
  activeFilter,
  onSelectFilter,
}: SummaryCardsProps) {
  return (
    <section
      aria-label="Fleet summary"
      className="grid grid-cols-2 gap-2.5 sm:grid-cols-5"
    >
      {ITEMS.map(({ key, label, accentClass }) => {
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
            className={`rounded-lg border px-3.5 py-2.5 text-left shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
              isActive
                ? 'border-brand-primary bg-brand-primary/5 ring-1 ring-brand-primary'
                : 'border-slate-200 bg-brand-card hover:bg-slate-50'
            }`}
          >
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p
              className={`mt-0.5 text-xl font-semibold tabular-nums ${accentClass}`}
            >
              {counts[key]}
            </p>
          </button>
        )
      })}
    </section>
  )
}
