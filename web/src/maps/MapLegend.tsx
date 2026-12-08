import type { FleetRoute } from '../services/FleetDataSource'
import { DEFAULT_ROUTE_COLOUR, STATUS_COLORS } from './mapConfig'

interface MapLegendProps {
  routes: FleetRoute[]
  showRoutes: boolean
  onToggleRoutes: (show: boolean) => void
}

const STATUS_ENTRIES: Array<{ label: string; colour: string }> = [
  { label: 'Moving', colour: STATUS_COLORS.moving },
  { label: 'Stopped', colour: STATUS_COLORS.stopped },
  { label: 'Stale GPS', colour: STATUS_COLORS.stale },
  { label: 'Offline', colour: STATUS_COLORS.offline },
]

export function MapLegend({
  routes,
  showRoutes,
  onToggleRoutes,
}: MapLegendProps) {
  return (
    <aside
      aria-label="Map legend"
      className="pointer-events-auto absolute bottom-3 left-3 z-10 max-w-[210px] rounded-lg border border-slate-200 bg-brand-card/95 p-2.5 text-xs shadow-sm backdrop-blur-xs"
    >
      <label className="flex cursor-pointer items-center gap-1.5 font-medium text-brand-text">
        <input
          type="checkbox"
          checked={showRoutes}
          onChange={(e) => onToggleRoutes(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-primary"
        />
        <span>Show routes</span>
      </label>

      {routes.length > 0 && (
        <div className="mt-2 border-t border-slate-200 pt-2">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Routes
          </p>
          <ul className="space-y-1">
            {routes.map((route) => (
              <li key={route.id} className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: route.colour ?? DEFAULT_ROUTE_COLOUR,
                  }}
                  aria-hidden="true"
                />
                <span className="truncate text-brand-text">{route.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-2 border-t border-slate-200 pt-2">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Bus Status
        </p>
        <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
          {STATUS_ENTRIES.map(({ label, colour }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: colour }}
                aria-hidden="true"
              />
              <span className="text-brand-text">{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
