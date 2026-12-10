import type { TelemetryReading } from '../types/telemetry'
import { computeBusStatus, type BusStatus } from './status'

export type AlertType = 'stale' | 'offline' | 'recovered' | 'overspeed'

export interface FleetAlert {
  id: string
  bus_id: string
  type: AlertType
  time: number
  message: string
  read: boolean
}

export const ALERT_COOLDOWN_MS = 60_000
export const MAX_ALERTS = 100

export interface EvaluateAlertsInput {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  prevStatuses: Record<string, BusStatus>
  lastAlertAtByKey: Record<string, number>
  nowMs: number
  serverOffsetMs: number
}

export interface EvaluateAlertsResult {
  alerts: FleetAlert[]
  nextStatuses: Record<string, BusStatus>
  nextLastAlertAtByKey: Record<string, number>
}

export function evaluateAlertTransitions({
  buses,
  busRoutes,
  prevStatuses,
  lastAlertAtByKey,
  nowMs,
  serverOffsetMs,
}: EvaluateAlertsInput): EvaluateAlertsResult {
  const alerts: FleetAlert[] = []
  const nextStatuses: Record<string, BusStatus> = {}
  const nextLastAlertAtByKey: Record<string, number> = { ...lastAlertAtByKey }

  for (const [busId, reading] of Object.entries(buses)) {
    const routeName = busRoutes[busId]
    if (!routeName || routeName === 'Unregistered') continue

    const currentStatus = computeBusStatus(reading, nowMs, serverOffsetMs)
    const prevStatus = prevStatuses[busId]
    nextStatuses[busId] = currentStatus

    if (prevStatus === undefined || prevStatus === currentStatus) continue

    let emittedType: AlertType | null = null
    let message = ''
    if (currentStatus === 'stale') {
      emittedType = 'stale'
      message = `${busId} lost GPS fix`
    } else if (currentStatus === 'offline') {
      emittedType = 'offline'
      message = `${busId} has gone offline`
    } else if (
      (prevStatus === 'offline' || prevStatus === 'stale') &&
      (currentStatus === 'moving' || currentStatus === 'stopped')
    ) {
      emittedType = 'recovered'
      message = `${busId} is back online`
    }

    if (emittedType !== null) {
      const key = `${busId}:${emittedType}`
      const prevAt = nextLastAlertAtByKey[key]
      if (prevAt === undefined || nowMs - prevAt >= ALERT_COOLDOWN_MS) {
        nextLastAlertAtByKey[key] = nowMs
        alerts.push({
          id: `${busId}-${emittedType}-${nowMs}`,
          bus_id: busId,
          type: emittedType,
          time: nowMs,
          message,
          read: false,
        })
      }
    }
  }

  return { alerts, nextStatuses, nextLastAlertAtByKey }
}
