import {
  AlertTriangle,
  CircleDot,
  Layers,
  PauseCircle,
  WifiOff,
} from 'lucide-react'
import { motion } from 'motion/react'
import { RollingDigits } from '../../motion/RollingDigits'
import {
  kpiCardVariant,
  kpiStaggerContainer,
  SPRING_SNAPPY,
} from '../../motion/variants'
import type { BusStatus } from '../../utils/status'

interface SummaryCardsProps {
  counts: Record<'total' | BusStatus, number>
  activeFilter: BusStatus | null
  onSelectFilter: (filter: BusStatus | null) => void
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
    <motion.div
      variants={kpiStaggerContainer}
      initial="hidden"
      animate="visible"
      className="space-y-2"
    >
      {/* Full-width Total fleet card */}
      <motion.button
        variants={kpiCardVariant}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.98 }}
        type="button"
        onClick={() => onSelectFilter(null)}
        aria-pressed={isTotalActive}
        className={`relative flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
          isTotalActive
            ? 'border-brand-primary bg-brand-primary/8 dark:border-emerald-500 dark:bg-emerald-950/60'
            : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800'
        }`}
      >
        {isTotalActive && (
          <motion.span
            layoutId="kpi-active-ring"
            transition={SPRING_SNAPPY}
            className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-brand-primary dark:ring-emerald-500"
            aria-hidden="true"
          />
        )}
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
          <Layers
            className="h-3.5 w-3.5 text-brand-primary dark:text-emerald-400"
            aria-hidden="true"
          />
          <span>Total Fleet</span>
        </span>
        <span className="text-lg font-bold leading-tight tabular-nums text-brand-text dark:text-slate-100">
          <RollingDigits value={counts.total} />
        </span>
      </motion.button>

      {/* Symmetric 2x2 status filter grid */}
      <div className="grid grid-cols-2 gap-2">
        {STATUS_ITEMS.map(({ key, label, accentClass, Icon }) => {
          const isActive = activeFilter === key
          return (
            <motion.button
              key={key}
              variants={kpiCardVariant}
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={() => onSelectFilter(isActive ? null : key)}
              aria-pressed={isActive}
              className={`relative flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent ${
                isActive
                  ? 'border-brand-primary bg-brand-primary/8 dark:border-emerald-500 dark:bg-emerald-950/60'
                  : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 dark:border-slate-800 dark:bg-slate-800/60 dark:hover:bg-slate-800'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="kpi-active-ring"
                  transition={SPRING_SNAPPY}
                  className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-brand-primary dark:ring-emerald-500"
                  aria-hidden="true"
                />
              )}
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
                <RollingDigits value={counts[key]} />
              </span>
            </motion.button>
          )
        })}
      </div>
    </motion.div>
  )
}
