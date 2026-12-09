import type { LineString } from 'geojson'
import { parseDataSourceMode, type DataSourceMode } from './apiConfig'
import { LiveFleetDataSource } from './liveFleetDataSource'
import { MockFleetDataSource } from './mockFleetDataSource'

export type ReadingListener = (reading: unknown) => void

export type ConnectionStatus =
  | 'mock'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'

export interface FleetRoute {
  id: string
  name: string
  colour?: string
  geometry: LineString
}

export interface FleetChangePayload {
  busIds: string[]
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
}

export interface FleetDataSource {
  start(): void
  stop(): void
  subscribe(listener: ReadingListener): () => void
  getBusRoutes?(): Record<string, string>
  getBusRouteIds?(): Record<string, string>
  getBusRegistrations?(): Record<string, string>
  getRoutes?(): FleetRoute[]
  onFleetChange?(listener: (payload: FleetChangePayload) => void): () => void
  onBusRoutesChange?(
    listener: (busRoutes: Record<string, string>) => void,
  ): () => void
  onBusRegistrationsChange?(
    listener: (busRegistrations: Record<string, string>) => void,
  ): () => void
  onConnectionStateChange?(
    listener: (status: ConnectionStatus) => void,
  ): () => void
  onFeedWarningChange?(listener: (stale: boolean) => void): () => void
  onServerTime?(listener: (serverOffsetMs: number) => void): () => void
  onError?(listener: (error: Error) => void): () => void
}

export type { DataSourceMode }

/**
 * Single config switch between mock and live telemetry sources.
 * Defaults to `mock` when `VITE_DATA_SOURCE` is unset.
 */
export const DATA_SOURCE_MODE: DataSourceMode = parseDataSourceMode()

export function createFleetDataSource(
  mode: DataSourceMode = DATA_SOURCE_MODE,
): FleetDataSource {
  if (mode === 'mock') {
    return new MockFleetDataSource()
  }

  return new LiveFleetDataSource()
}
