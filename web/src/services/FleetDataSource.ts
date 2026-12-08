import type { TelemetryReading } from '../types/telemetry'
import { MockFleetDataSource } from './mockFleetDataSource'

export type ReadingListener = (reading: TelemetryReading) => void

export type ConnectionStatus =
  | 'mock'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'

export interface FleetDataSource {
  start(): void
  stop(): void
  subscribe(listener: ReadingListener): () => void
  getBusRoutes?(): Record<string, string>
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
