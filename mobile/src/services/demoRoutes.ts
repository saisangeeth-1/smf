import type { RouteLineString } from './FleetDataSource'

export interface Waypoint {
  latitude: number
  longitude: number
}

export interface DemoRoute {
  id: string
  name: string
  colour: string
  waypoints: readonly Waypoint[]
}

export const DEMO_ROUTES: readonly DemoRoute[] = [
  {
    id: 'ROUTE_1',
    name: 'OMR Express',
    colour: '#2563EB',
    waypoints: [
      { latitude: 13.0063, longitude: 80.2476 },
      { latitude: 12.9852, longitude: 80.2528 },
      { latitude: 12.9617, longitude: 80.2448 },
      { latitude: 12.9365, longitude: 80.2367 },
      { latitude: 12.9114, longitude: 80.2292 },
      { latitude: 12.8998, longitude: 80.2279 },
      { latitude: 12.8705, longitude: 80.2257 },
      { latitude: 12.8998, longitude: 80.2279 },
      { latitude: 12.9365, longitude: 80.2367 },
      { latitude: 12.9852, longitude: 80.2528 },
    ],
  },
  {
    id: 'ROUTE_2',
    name: 'Velachery - Sholinganallur',
    colour: '#9333EA',
    waypoints: [
      { latitude: 12.9791, longitude: 80.2185 },
      { latitude: 12.9522, longitude: 80.2054 },
      { latitude: 12.9278, longitude: 80.1972 },
      { latitude: 12.9082, longitude: 80.2098 },
      { latitude: 12.8954, longitude: 80.2215 },
      { latitude: 12.8742, longitude: 80.2248 },
      { latitude: 12.9082, longitude: 80.2098 },
      { latitude: 12.9278, longitude: 80.1972 },
      { latitude: 12.9522, longitude: 80.2054 },
    ],
  },
]

export function demoRouteToLineString(route: DemoRoute): RouteLineString {
  return {
    type: 'LineString',
    coordinates: route.waypoints.map((wp) => [wp.longitude, wp.latitude]),
  }
}
