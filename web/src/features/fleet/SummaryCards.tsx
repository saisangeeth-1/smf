import { Card } from '../../components/ui/Card'
import type { BusStatus } from '../../utils/status'

interface SummaryCardsProps {
  counts: Record<'total' | BusStatus, number>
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

export function SummaryCards({ counts }: SummaryCardsProps) {
  return (
    <section
      aria-label="Fleet summary"
      className="grid grid-cols-2 gap-2.5 sm:grid-cols-5"
    >
      {ITEMS.map(({ key, label, accentClass }) => (
        <Card key={key} className="px-3.5 py-2.5">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className={`mt-0.5 text-xl font-semibold tabular-nums ${accentClass}`}>
            {counts[key]}
          </p>
        </Card>
      ))}
    </section>
  )
}
