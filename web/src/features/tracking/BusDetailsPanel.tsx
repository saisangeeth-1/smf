import {
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Navigation,
  Wifi,
  WifiOff,
  X,
  AlertTriangle,
} from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { SPRING_SNAPPY } from '../../motion/variants'
import type { TelemetryReading } from '../../types/telemetry'
import { formatRelativeAge, formatTime } from '../../utils/format'
import { computeBusStatus } from '../../utils/status'
import { BusStatusBadge } from '../fleet/BusStatusBadge'

interface BusDetailsPanelProps {
  reading: TelemetryReading | null
  routeName: string
  routeId?: string
  routeColour?: string
  registration?: string
  followBus: boolean
  nowMs: number
  serverOffsetMs: number
  onToggleFollow: (follow: boolean) => void
  onClearSelection: () => void
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to execCommand fallback
    }
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export function BusDetailsPanel({
  reading,
  routeName,
  routeId,
  routeColour,
  registration,
  followBus,
  nowMs,
  serverOffsetMs,
  onToggleFollow,
  onClearSelection,
}: BusDetailsPanelProps) {
  const [copiedBusId, setCopiedBusId] = useState<string | null>(null)

  useEffect(() => {
    if (!copiedBusId) {
      return
    }
    const id = setTimeout(() => setCopiedBusId(null), 1500)
    return () => clearTimeout(id)
  }, [copiedBusId])

  if (!reading) {
    return null
  }

  const status = computeBusStatus(reading, nowMs, serverOffsetMs)
  const isOffline = status === 'offline'
  const coordsText = `${reading.latitude.toFixed(6)}, ${reading.longitude.toFixed(6)}`
  const copied = copiedBusId === reading.bus_id
  const fixAge = formatRelativeAge(reading.fix_time, nowMs, serverOffsetMs)
  const contactAge = formatRelativeAge(
    reading.received_at,
    nowMs,
    serverOffsetMs,
  )

  const handleCopyCoords = async () => {
    const ok = await copyTextWithFallback(coordsText)
    if (ok) {
      setCopiedBusId(reading.bus_id)
    }
  }

  return (
    <aside
      key={`${reading.bus_id}-${status}`}
      aria-label={`Details for ${reading.bus_id}`}
      className="animate-status-highlight pointer-events-auto rounded-xl border border-slate-200 bg-brand-card/98 p-3.5 text-brand-text shadow-lg backdrop-blur-xs lg:w-[324px] dark:border-slate-700 dark:bg-slate-900/98 dark:text-slate-100"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold leading-tight text-brand-text dark:text-slate-100">
              {reading.bus_id}
            </h2>
            <BusStatusBadge status={status} compact />
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            {routeColour && (
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: routeColour }}
                aria-hidden="true"
              />
            )}
            <span className="truncate">
              {routeId ? `${routeId.replace('ROUTE_', 'R')} · ` : ''}
              {routeName}
            </span>
            {registration && (
              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {registration}
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onClearSelection}
          aria-label="Close bus details"
          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-text dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Primary metrics: Speed & Heading */}
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-100 bg-brand-bg/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Speed
          </p>
          <p className="mt-0.5 text-base font-bold tabular-nums text-brand-text dark:text-slate-100">
            {reading.speed_kmh.toFixed(1)} km/h
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Heading
          </p>
          <p className="mt-0.5 inline-flex items-center gap-1 text-base font-bold tabular-nums text-brand-text dark:text-slate-100">
            <Navigation
              className="h-3.5 w-3.5 text-brand-primary dark:text-emerald-400"
              style={{ transform: `rotate(${reading.heading_deg}deg)` }}
              aria-hidden="true"
            />
            <span>{Math.round(reading.heading_deg)}°</span>
          </p>
        </div>
      </div>

      {/* Health pills: GPS validity & Device contact */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px] font-medium">
        <div
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 ${
            reading.gps_valid
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : 'bg-orange-50 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
          }`}
        >
          {reading.gps_valid ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {reading.gps_valid ? 'GPS fix valid' : 'GPS invalid'}
          </span>
        </div>

        <div
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 ${
            isOffline
              ? 'bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300'
              : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
          }`}
        >
          {isOffline ? (
            <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {isOffline ? 'Device offline' : 'Device connected'}
          </span>
        </div>
      </div>

      {/* Freshness, timestamps, sequence & coordinates */}
      <dl className="mt-2.5 space-y-1 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-500 dark:text-slate-400">GPS fix</dt>
          <dd className="font-medium tabular-nums text-brand-text dark:text-slate-200">
            {formatTime(reading.fix_time)}{' '}
            <span className="text-slate-500 dark:text-slate-400">({fixAge})</span>
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-500 dark:text-slate-400">Last contact</dt>
          <dd className="font-medium tabular-nums text-brand-text dark:text-slate-200">
            {formatTime(reading.received_at)}{' '}
            <span className="text-slate-500 dark:text-slate-400">
              ({contactAge})
            </span>
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-500 dark:text-slate-400">Coordinates</dt>
          <dd className="font-medium tabular-nums text-brand-text dark:text-slate-200">
            {coordsText}
          </dd>
        </div>

        <div className="flex items-center justify-between gap-2">
          <dt className="text-slate-500 dark:text-slate-400">Sequence</dt>
          <dd className="font-medium tabular-nums text-brand-text dark:text-slate-200">
            #{reading.sequence}
          </dd>
        </div>
      </dl>

      {/* Actions: Follow bus & Copy location */}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <motion.div whileTap={{ scale: 0.96 }} transition={SPRING_SNAPPY}>
          <Button
            variant={followBus ? 'default' : 'outline'}
            onClick={() => onToggleFollow(!followBus)}
            aria-pressed={followBus}
            className="h-8 w-full text-xs"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{followBus ? 'Following' : 'Follow bus'}</span>
          </Button>
        </motion.div>

        <motion.div whileTap={{ scale: 0.96 }}>
          <Button
            variant="outline"
            onClick={() => void handleCopyCoords()}
            className="h-8 w-full text-xs"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-700 dark:text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy location</span>
              </>
            )}
          </Button>
        </motion.div>
      </div>
    </aside>
  )
}
