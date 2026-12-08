import { Search } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { Input } from '../../components/ui/Input'
import type { TelemetryReading } from '../../types/telemetry'
import { formatRelativeAge } from '../../utils/format'
import { computeBusStatus, type BusStatus } from '../../utils/status'
import { BusStatusBadge } from './BusStatusBadge'

interface BusListProps {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
  routeColours: Record<string, string>
  selectedBusId: string | null
  statusFilter: BusStatus | null
  nowMs: number
  serverOffsetMs: number
  onSelectBus: (busId: string) => void
}

interface BusListRowProps {
  busId: string
  routeName: string
  routeColour?: string
  status: BusStatus
  lastSeen: string
  isSelected: boolean
  onSelect: (busId: string) => void
}

const BusListRow = memo(function BusListRow({
  busId,
  routeName,
  routeColour,
  status,
  lastSeen,
  isSelected,
  onSelect,
}: BusListRowProps) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(busId)}
        className={`w-full px-3 py-2.5 text-left transition-colors hover:bg-slate-50 ${
          isSelected
            ? 'bg-brand-accent/8 ring-1 ring-inset ring-brand-accent/30'
            : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-brand-text">
            {busId}
          </span>
          <BusStatusBadge status={status} />
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="flex min-w-0 items-center gap-1.5">
            {routeColour && (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: routeColour }}
                aria-hidden="true"
              />
            )}
            <span className="truncate">{routeName}</span>
          </span>
          <span className="shrink-0 tabular-nums">last seen {lastSeen}</span>
        </div>
      </button>
    </li>
  )
})

export function BusList({
  buses,
  busRoutes,
  busRouteIds,
  routeColours,
  selectedBusId,
  statusFilter,
  nowMs,
  serverOffsetMs,
  onSelectBus,
}: BusListProps) {
  const [query, setQuery] = useState('')
  const normalizedQuery = query.trim().toLowerCase()

  const sortedBuses = useMemo(
    () =>
      Object.values(buses).sort((a, b) => a.bus_id.localeCompare(b.bus_id)),
    [buses],
  )

  const filteredBuses = sortedBuses.filter((reading) => {
    if (statusFilter !== null) {
      const status = computeBusStatus(reading, nowMs, serverOffsetMs)
      if (status !== statusFilter) {
        return false
      }
    }
    if (!normalizedQuery) {
      return true
    }
    const routeName = busRoutes[reading.bus_id] ?? 'Unregistered'
    return (
      reading.bus_id.toLowerCase().includes(normalizedQuery) ||
      routeName.toLowerCase().includes(normalizedQuery)
    )
  })

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-slate-200 p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bus ID or route..."
            aria-label="Search buses"
            className="pl-8"
          />
        </div>
      </div>

      <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto">
        {filteredBuses.length === 0 ? (
          <li className="p-4 text-center text-sm text-slate-500">
            No matching buses
          </li>
        ) : (
          filteredBuses.map((reading) => {
            const routeName = busRoutes[reading.bus_id] ?? 'Unregistered'
            const routeId = busRouteIds[reading.bus_id]
            const routeColour = routeId ? routeColours[routeId] : undefined
            const status = computeBusStatus(reading, nowMs, serverOffsetMs)
            const lastSeen = formatRelativeAge(
              reading.received_at,
              nowMs,
              serverOffsetMs,
            )

            return (
              <BusListRow
                key={reading.bus_id}
                busId={reading.bus_id}
                routeName={routeName}
                routeColour={routeColour}
                status={status}
                lastSeen={lastSeen}
                isSelected={reading.bus_id === selectedBusId}
                onSelect={onSelectBus}
              />
            )
          })
        )}
      </ul>
    </Card>
  )
}
