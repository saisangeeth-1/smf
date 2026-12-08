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

export interface OverspeedConfig {
  enabled: boolean
  speedLimitKmh: number | null
}

/**
 * TODO: Enable and set speedLimitKmh once the college supplies the official
 * fleet speed limit. Must do nothing while disabled.
 */
export const OVERSPEED_CONFIG: OverspeedConfig = {
  enabled: false,
  speedLimitKmh: null,
}

export interface EvaluateAlertsInput {
  buses: Record<string, TelemetryReading>
  busRoutes: Record<string, string>
  prevStatuses: Record<string, BusStatus>
  lastAlertAtByKey: Record<string, number>
  nowMs: number
  serverOffsetMs: number
  overspeedConfig?: OverspeedConfig
}

export interface EvaluateAlertsResult {
  alerts: FleetAlert[]
  nextStatuses: Record<string, BusStatus>
  nextLastAlertAtByKey: Record<string, number>
}

function canEmitWithCooldown(
  lastAlertAtByKey: Record<string, number>,
  busId: string,
  type: AlertType,
  nowMs: number,
): boolean {
  const key = `${busId}:${type}`
  const prevAt = lastAlertAtByKey[key]
  if (prevAt !== undefined && nowMs - prevAt < ALERT_COOLDOWN_MS) {
    return false
  }
  return true
}

export function evaluateAlertTransitions({
  buses,
  busRoutes,
  prevStatuses,
  lastAlertAtByKey,
  nowMs,
  serverOffsetMs,
  overspeedConfig = OVERSPEED_CONFIG,
}: EvaluateAlertsInput): EvaluateAlertsResult {
  const alerts: FleetAlert[] = []
  const nextStatuses: Record<string, BusStatus> = {}
  const nextLastAlertAtByKey: Record<string, number> = { ...lastAlertAtByKey }

  for (const [busId, reading] of Object.entries(buses)) {
    const routeName = busRoutes[busId]
    if (!routeName || routeName === 'Unregistered') {
      continue
    }

    const currentStatus = computeBusStatus(reading, nowMs, serverOffsetMs)
    const prevStatus = prevStatuses[busId]
    nextStatuses[busId] = currentStatus

    // Never emit alerts on the first status evaluation for a bus
    if (prevStatus === undefined) {
      continue
    }

    if (prevStatus !== currentStatus) {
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

      if (
        emittedType !== null &&
        canEmitWithCooldown(nextLastAlertAtByKey, busId, emittedType, nowMs)
      ) {
        nextLastAlertAtByKey[`${busId}:${emittedType}`] = nowMs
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

    // Overspeed detection (disabled until college provides official limit)
    if (
      overspeedConfig.enabled &&
      overspeedConfig.speedLimitKmh !== null &&
      (currentStatus === 'moving' || currentStatus === 'stopped') &&
      reading.speed_kmh > overspeedConfig.speedLimitKmh &&
      canEmitWithCooldown(nextLastAlertAtByKey, busId, 'overspeed', nowMs)
    ) {
      nextLastAlertAtByKey[`${busId}:overspeed`] = nowMs
      alerts.push({
        id: `${busId}-overspeed-${nowMs}`,
        bus_id: busId,
        type: 'overspeed',
        time: nowMs,
        message: `${busId} exceeded ${overspeedConfig.speedLimitKmh} km/h`,
        read: false,
      })
    }
  }

  return {
    alerts,
    nextStatuses,
    nextLastAlertAtByKey,
  }
}
