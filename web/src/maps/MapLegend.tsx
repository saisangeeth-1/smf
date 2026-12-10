import type { FleetRoute } from '../services/FleetDataSource'
import { DEFAULT_ROUTE_COLOUR, STATUS_COLORS } from './mapConfig'

interface MapLegendProps {
  routes: FleetRoute[]
}

const STATUS_ENTRIES: Array<{ label: string; colour: string }> = [
  { label: 'Moving', colour: STATUS_COLORS.moving },
  { label: 'Stopped', colour: STATUS_COLORS.stopped },
  { label: 'Stale GPS', colour: STATUS_COLORS.stale },
  { label: 'Offline', colour: STATUS_COLORS.offline },
]

export function MapLegend({ routes }: MapLegendProps) {
  return (
    <aside
      aria-label="Map legend"
      className="pointer-events-auto absolute bottom-3 left-3 z-10 hidden max-w-[200px] rounded-lg border border-slate-200 bg-brand-card/95 p-2.5 text-xs shadow-sm backdrop-blur-xs sm:block dark:border-slate-700 dark:bg-slate-900/95"
    >
      {routes.length > 0 && (
        <div>
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Routes
          </p>
          <ul className="space-y-1">
            {routes.map((route) => (
              <li key={route.id} className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-300 dark:ring-white/40"
                  style={{
                    backgroundColor: route.colour ?? DEFAULT_ROUTE_COLOUR,
                  }}
                  aria-hidden="true"
                />
                <span className="truncate text-[11px] text-brand-text dark:text-slate-200">
                  {route.name}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div
        className={
          routes.length > 0
            ? 'mt-2 border-t border-slate-200 pt-2 dark:border-slate-800'
            : ''
        }
      >
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Bus Status
        </p>
        <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
          {STATUS_ENTRIES.map(({ label, colour }) => (
            <li key={label} className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: colour }}
                aria-hidden="true"
              />
              <span className="text-[11px] text-brand-text dark:text-slate-200">
                {label}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
