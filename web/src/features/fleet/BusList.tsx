import { Search } from 'lucide-react'
import { motion } from 'motion/react'
import { memo, useEffect, useMemo, useState } from 'react'
import { Input } from '../../components/ui/Input'
import { SPRING_SNAPPY } from '../../motion/variants'
import type { TelemetryReading } from '../../types/telemetry'
import { formatRelativeAge } from '../../utils/format'
import { computeBusStatus, type BusStatus } from '../../utils/status'
import { STATUS_BADGE_META } from './statusMeta'

interface BusListProps {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
  busRegistrations: Record<string, string>
  routeColours: Record<string, string>
  selectedBusId: string | null
  statusFilter: BusStatus | null
  nowMs: number
  serverOffsetMs: number
  onSelectBus: (busId: string) => void
}

interface BusListRowProps {
  busId: string
  registration?: string
  routeId?: string
  routeName: string
  routeColour?: string
  status: BusStatus
  speedKmh?: number
  lastSeen: string
  isSelected: boolean
  entranceDelay?: number
  onSelect: (busId: string) => void
}

function formatSpeed(speed: number): string {
  return speed.toFixed(1) + ' km/h'
}

function getShortRouteCode(routeId?: string): string | null {
  if (!routeId) {
    return null
  }
  const match = routeId.match(/(\d+)$/)
  if (match) {
    return `R${match[1]}`
  }
  return routeId.slice(0, 4).toUpperCase()
}

const BusListRow = memo(function BusListRow({
  busId,
  registration,
  routeId,
  routeName,
  routeColour,
  status,
  speedKmh,
  lastSeen,
  isSelected,
  entranceDelay,
  onSelect,
}: BusListRowProps) {
  const statusMeta = STATUS_BADGE_META[status]
  const routeCode = getShortRouteCode(routeId)

  return (
    <motion.li
      initial={entranceDelay !== undefined ? { opacity: 0, x: -8 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={
        entranceDelay !== undefined
          ? { duration: 0.24, delay: entranceDelay }
          : undefined
      }
      className="relative"
    >
      {isSelected && (
        <motion.span
          layoutId="selected-bus-accent"
          transition={SPRING_SNAPPY}
          className="pointer-events-none absolute top-1.5 bottom-1.5 left-0 z-10 w-1 rounded-r bg-brand-accent dark:bg-blue-400"
          aria-hidden="true"
        />
      )}
      <motion.button
        whileTap={{ scale: 0.99 }}
        type="button"
        onClick={() => onSelect(busId)}
        aria-current={isSelected ? 'true' : undefined}
        className={`w-full px-3 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70 ${
          isSelected
            ? 'bg-brand-accent/8 ring-1 ring-inset ring-brand-accent/40 dark:bg-blue-500/15 dark:ring-blue-400/40'
            : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusMeta.dotClass}`}
              title={statusMeta.label}
              aria-hidden="true"
            />
            <span className="truncate text-sm font-semibold text-brand-text dark:text-slate-100">
              {busId}
            </span>
            {routeCode && (
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                style={{
                  backgroundColor: routeColour
                    ? `${routeColour}1A`
                    : 'rgba(9, 86, 68, 0.1)',
                  color: routeColour ?? '#095644',
                }}
              >
                {routeCode}
              </span>
            )}
          </div>

          <span className="shrink-0 text-xs font-semibold tabular-nums text-brand-text dark:text-slate-100">
            {speedKmh === undefined ? '—' : formatSpeed(speedKmh)}
          </span>
        </div>

        <div className="mt-1 flex items-center justify-between gap-2 pl-4 text-xs text-slate-500 dark:text-slate-400">
          <span className="flex min-w-0 items-center gap-1.5">
            {routeColour && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: routeColour }}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{routeName}</span>
            {registration && (
              <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {registration}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
            <span className="sr-only">{statusMeta.label}</span>
            {status !== 'moving' && (
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {statusMeta.label} ·
              </span>
            )}
            <span>{lastSeen}</span>
          </span>
        </div>
      </motion.button>
    </motion.li>
  )
})

export function BusList({
  buses,
  busRoutes,
  busRouteIds,
  busRegistrations,
  routeColours,
  selectedBusId,
  statusFilter,
  nowMs,
  serverOffsetMs,
  onSelectBus,
}: BusListProps) {
  const [query, setQuery] = useState('')
  const [hasStaggered, setHasStaggered] = useState(false)
  const sortedBuses = useMemo(
    () => [...new Set([...Object.keys(busRoutes), ...Object.keys(buses)])].sort(),
    [busRoutes, buses],
  )
  const totalCount = sortedBuses.length

  useEffect(() => {
    if (totalCount > 0 && !hasStaggered) {
      const id = setTimeout(() => {
        setHasStaggered(true)
      }, 450)
      return () => clearTimeout(id)
    }
  }, [totalCount, hasStaggered])
  const normalizedQuery = query.trim().toLowerCase()

  const filteredBuses = sortedBuses.filter((busId) => {
    const reading = buses[busId]
    if (statusFilter !== null) {
      const status = computeBusStatus(reading, nowMs, serverOffsetMs)
      if (status !== statusFilter) {
        return false
      }
    }
    if (!normalizedQuery) {
      return true
    }
    const routeName = busRoutes[busId] ?? 'Unregistered'
    const registration = busRegistrations[busId] ?? ''
    return (
      busId.toLowerCase().includes(normalizedQuery) ||
      routeName.toLowerCase().includes(normalizedQuery) ||
      (registration.length > 0 &&
        registration.toLowerCase().includes(normalizedQuery))
    )
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="border-b border-slate-200 px-3 pb-2.5 pt-2 dark:border-slate-800">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bus, route, reg..."
            aria-label="Search buses"
            className="h-8 pl-8 text-xs"
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            {filteredBuses.length} of {totalCount} buses
          </span>
          {statusFilter && (
            <span className="rounded bg-brand-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand-primary dark:bg-emerald-950/70 dark:text-emerald-300">
              Filter: {STATUS_BADGE_META[statusFilter].label}
            </span>
          )}
        </div>
      </div>

      <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
        {totalCount === 0 && !query.trim() && !statusFilter ? (
          Array.from({ length: 4 }).map((_, idx) => (
            <li key={idx} className="animate-pulse px-3 py-2.5" aria-hidden="true">
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-12 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="mt-1.5 flex items-center justify-between">
                <div className="h-2.5 w-32 rounded bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-2.5 w-10 rounded bg-slate-100 dark:bg-slate-800/70" />
              </div>
            </li>
          ))
        ) : filteredBuses.length === 0 ? (
          <li className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching buses
          </li>
        ) : (
          filteredBuses.map((busId, index) => {
            const reading = buses[busId]
            const routeName = busRoutes[busId] ?? 'Unregistered'
            const routeId = busRouteIds[busId]
            const routeColour = routeId ? routeColours[routeId] : undefined
            const registration = busRegistrations[busId]
            const status = computeBusStatus(reading, nowMs, serverOffsetMs)
            const lastSeen = reading
              ? formatRelativeAge(reading.received_at, nowMs, serverOffsetMs)
              : 'No position yet'
            const entranceDelay =
              !hasStaggered && index < 12 ? 0.22 + index * 0.024 : undefined

            return (
              <BusListRow
                key={busId}
                busId={busId}
                registration={registration}
                routeId={routeId}
                routeName={routeName}
                routeColour={routeColour}
                status={status}
                speedKmh={reading?.speed_kmh}
                lastSeen={lastSeen}
                isSelected={busId === selectedBusId}
                entranceDelay={entranceDelay}
                onSelect={onSelectBus}
              />
            )
          })
        )}
      </ul>
    </div>
  )
}
