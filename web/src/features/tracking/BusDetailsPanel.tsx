import { Bus, Crosshair, Navigation, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import type { TelemetryReading } from '../../types/telemetry'
import { formatRelativeAge, formatTime } from '../../utils/format'
import { computeBusStatus } from '../../utils/status'
import { BusStatusBadge } from '../fleet/BusStatusBadge'

interface BusDetailsPanelProps {
  reading: TelemetryReading | null
  routeName: string
  routeColour?: string
  followBus: boolean
  nowMs: number
  serverOffsetMs: number
  onToggleFollow: (follow: boolean) => void
  onClearSelection: () => void
}

export function BusDetailsPanel({
  reading,
  routeName,
  routeColour,
  followBus,
  nowMs,
  serverOffsetMs,
  onToggleFollow,
  onClearSelection,
}: BusDetailsPanelProps) {
  if (!reading) {
    return (
      <Card className="flex h-full flex-col items-center justify-center p-6 text-center">
        <Bus className="h-8 w-8 text-slate-300" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium text-brand-text">
          No bus selected
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Select a bus from the list or click a marker on the map to inspect
          live telemetry.
        </p>
      </Card>
    )
  }

  const status = computeBusStatus(reading, nowMs, serverOffsetMs)

  return (
    <Card className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-brand-text">
              {reading.bus_id}
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              {routeColour && (
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: routeColour }}
                  aria-hidden="true"
                />
              )}
              <span>{routeName}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <BusStatusBadge status={status} />
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Clear selection"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <dl className="mt-3 space-y-2.5 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-slate-500">Speed</dt>
            <dd className="font-medium tabular-nums text-brand-text">
              {reading.speed_kmh.toFixed(1)} km/h
            </dd>
          </div>

          <div className="flex items-center justify-between">
            <dt className="text-slate-500">Heading</dt>
            <dd className="inline-flex items-center gap-1 font-medium tabular-nums text-brand-text">
              <Navigation
                className="h-3.5 w-3.5 text-slate-400"
                style={{ transform: `rotate(${reading.heading_deg}deg)` }}
                aria-hidden="true"
              />
              {Math.round(reading.heading_deg)}°
            </dd>
          </div>

          <div className="flex items-center justify-between">
            <dt className="text-slate-500">GPS validity</dt>
            <dd
              className={`font-medium ${
                reading.gps_valid ? 'text-emerald-700' : 'text-orange-700'
              }`}
            >
              {reading.gps_valid ? 'Valid fix' : 'Invalid / No fix'}
            </dd>
          </div>

          <div className="flex items-center justify-between">
            <dt className="text-slate-500">Fix time</dt>
            <dd className="text-right font-medium tabular-nums text-brand-text">
              {formatTime(reading.fix_time)}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({formatRelativeAge(reading.fix_time, nowMs, serverOffsetMs)})
              </span>
            </dd>
          </div>

          <div className="flex items-center justify-between">
            <dt className="text-slate-500">Last contact</dt>
            <dd className="text-right font-medium tabular-nums text-brand-text">
              {formatTime(reading.received_at)}{' '}
              <span className="text-xs font-normal text-slate-500">
                ({formatRelativeAge(reading.received_at, nowMs, serverOffsetMs)})
              </span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-4 border-t border-slate-200 pt-3">
        <Button
          variant={followBus ? 'default' : 'outline'}
          onClick={() => onToggleFollow(!followBus)}
          aria-pressed={followBus}
          className="w-full"
        >
          <Crosshair className="h-4 w-4" aria-hidden="true" />
          <span>{followBus ? 'Following bus' : 'Follow bus'}</span>
        </Button>
      </div>
    </Card>
  )
}
