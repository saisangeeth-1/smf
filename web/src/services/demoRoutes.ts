import type { LineString } from 'geojson'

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

/**
 * Two placeholder Chennai bus routes (OMR corridor and Medavakkam-Sholinganallur)
 * used by the mock data source until live backend routes are wired.
 */
export const DEMO_ROUTES: readonly DemoRoute[] = [
  {
    id: 'ROUTE_1',
    name: 'OMR Express',
    colour: '#2563EB',
    waypoints: [
      { latitude: 13.0063, longitude: 80.2476 }, // Madhya Kailash
      { latitude: 12.9852, longitude: 80.2528 }, // Tidel Park / Thiruvanmiyur
      { latitude: 12.9617, longitude: 80.2448 }, // Perungudi
      { latitude: 12.9365, longitude: 80.2367 }, // Thoraipakkam
      { latitude: 12.9114, longitude: 80.2292 }, // Karapakkam
      { latitude: 12.8998, longitude: 80.2279 }, // Sholinganallur
      { latitude: 12.8705, longitude: 80.2257 }, // Semmancheri
      { latitude: 12.8998, longitude: 80.2279 }, // Return leg
      { latitude: 12.9365, longitude: 80.2367 },
      { latitude: 12.9852, longitude: 80.2528 },
    ],
  },
  {
    id: 'ROUTE_2',
    name: 'Velachery - Sholinganallur',
    colour: '#9333EA',
    waypoints: [
      { latitude: 12.9791, longitude: 80.2185 }, // Velachery
      { latitude: 12.9522, longitude: 80.2054 }, // Pallikaranai North
      { latitude: 12.9278, longitude: 80.1972 }, // Medavakkam
      { latitude: 12.9082, longitude: 80.2098 }, // Perumbakkam
      { latitude: 12.8954, longitude: 80.2215 }, // Elcot / Sholinganallur
      { latitude: 12.8742, longitude: 80.2248 }, // Navalur approach
      { latitude: 12.9082, longitude: 80.2098 }, // Return leg
      { latitude: 12.9278, longitude: 80.1972 },
      { latitude: 12.9522, longitude: 80.2054 },
    ],
  },
]

export function demoRouteToLineString(route: DemoRoute): LineString {
  return {
    type: 'LineString',
    coordinates: route.waypoints.map((wp) => [wp.longitude, wp.latitude]),
  }
}
