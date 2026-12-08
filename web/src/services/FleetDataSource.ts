import type { LineString } from 'geojson'
import { MockFleetDataSource } from './mockFleetDataSource'

export type ReadingListener = (reading: unknown) => void

export type ConnectionStatus =
  | 'mock'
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
  getRoutes?(): FleetRoute[]
  onFleetChange?(listener: (payload: FleetChangePayload) => void): () => void
}

export type DataSourceMode = 'mock' | 'live'

/**
 * Single config switch between mock and live telemetry sources.
 */
export const DATA_SOURCE_MODE: DataSourceMode = 'mock'

export function createFleetDataSource(
  mode: DataSourceMode = DATA_SOURCE_MODE,
): FleetDataSource {
  if (mode === 'mock') {
    return new MockFleetDataSource()
  }

  throw new Error('Live FleetDataSource is not implemented yet (planned for M4).')
}
