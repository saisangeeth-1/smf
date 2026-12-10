export type ConnectionStatus =
  | 'mock'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'

export type DataSourceMode = 'mock' | 'live'

export interface RouteLineString {
  type: 'LineString'
  coordinates: [number, number][]
}

export interface FleetRoute {
  id: string
  name: string
  colour?: string
  geometry: RouteLineString
}

export type ReadingListener = (reading: unknown) => void

export interface FleetChangePayload {
  busIds: string[]
  busRoutes: Record<string, string>
  busRouteIds: Record<string, string>
}

export interface FleetDataSource {
  start(): void
  stop(): void
  subscribe(listener: ReadingListener): () => void
  onFleetChange?(listener: (payload: FleetChangePayload) => void): () => void
  onBusRoutesChange?(listener: (routes: Record<string, string>) => void): () => void
  onBusRegistrationsChange?(
    listener: (registrations: Record<string, string>) => void,
  ): () => void
  onConnectionStateChange?(listener: (status: ConnectionStatus) => void): () => void
  onFeedWarningChange?(listener: (stale: boolean) => void): () => void
  onServerTime?(listener: (serverOffsetMs: number) => void): () => void
  onError?(listener: (error: Error) => void): () => void
  getBusRoutes?(): Record<string, string>
  getBusRouteIds?(): Record<string, string>
  getBusRegistrations?(): Record<string, string>
  getRoutes?(): FleetRoute[]
}
