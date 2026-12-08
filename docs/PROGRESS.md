# PROGRESS.md

The agent updates this file after finishing each milestone. Work in order; do not skip ahead.

## Milestones

### M0 — Project setup
- [ ] Git repo created, `AGENTS.md`, `docs/API-CONTRACT.md`, `docs/PROGRESS.md` committed
- [x] Vite + React + TypeScript (strict) scaffolded in `web/`
- [x] Tailwind configured with college colours and Inter font
- [x] ESLint, `typecheck`, `test` scripts working

### M1 — Map and mock data
- [x] Zod telemetry schema and types (`src/types/telemetry.ts`)
- [x] `FleetDataSource` interface + mock implementation (10 buses on 1-2 demo routes)
- [x] Zustand `fleetStore` holds latest reading per bus
- [x] MapLibre map (OpenFreeMap) initialised once
- [x] Buses drawn from a GeoJSON source, rotated by heading, coloured by status

### M2 — Fleet UI
- [x] `status.ts` with thresholds in one config + Vitest tests
- [x] Summary cards: total / moving / stopped / stale / offline
- [x] Searchable bus list with status badge and "last seen"
- [x] Bus details panel (speed, GPS validity, fix time, contact time, route)
- [x] Follow-bus toggle (map only recentres when on)
- [x] Connection indicator in header

### M2.5 — Route visuals
- [x] Route colours and GeoJSON exposed via `FleetDataSource`
- [x] Planned route lines layer with white casing and selection highlight
- [x] Capped 30-point trail buffer per bus + Vitest tests
- [x] Route colour dots in bus list and details panel
- [x] Map legend with route colours, status colours, and "Show routes" toggle

### M3 — Data correctness
- [x] Reject invalid coordinates/speeds/headings
- [x] Ignore duplicates and out-of-order readings (Vitest tests)
- [x] `gps_valid: false` does not move the marker
- [x] Bus list and details still work if map tiles fail
- [x] Smooth marker movement between updates (visual only)

### M3.5 — Quick wins
- [x] Follow mode turns off on manual map drag, zoom, or rotate
- [x] Tabular numbers (`tabular-nums`) on numeric telemetry, ages, and counts
- [x] Clickable summary card filter pills filtering list and map
- [x] "Fit all buses" button on the map
- [x] Copy coordinates (`lat, lon`) button in details panel
- [x] Zoom-aware `bus_id` labels with style font and collision hiding

### M3.6 — Demo controls
- [x] Observable runtime mock settings (fleet size, faults, playback speed, network drop)
- [x] Header "Mock feed" button opening "Demo controls" popover (mock mode only)
- [x] Fleet size selector (10 / 30 / 60 / 120) syncing store, trails, and map
- [x] Fault toggles, 20s network drop, 1x/2x/5x playback speed, and Reset
- [x] Live stats inside popover (readings/sec, dropped counters, bus count)
- [x] Vitest tests for bus scaling and reset + 120-bus responsiveness check

### M4 — Live backend integration
- [ ] REST client: `/api/positions/latest`, `/api/buses`
- [ ] WebSocket client with backoff reconnect and snapshot reload
- [ ] Live/mock switch via config
- [ ] Test with standalone simulator at 120 buses

### M5 — MVP hardening
- [ ] Run acceptance checks (below)
- [ ] 30-minute run with no visible slowdown or memory growth
- [ ] Works in Chrome and Edge, usable on a phone browser
- [ ] Check map tiles on the demo machine's network
- [ ] No secrets in the client bundle

## MVP acceptance checks

- Map and bus list appear
- 120 simulated buses all shown, none missing
- Markers move without reloading the map
- Search finds the right bus; selecting shows correct details
- Follow mode only follows when enabled
- Old reading never replaces a newer one; duplicates ignored
- Invalid coordinates rejected safely
- GPS lost -> stale state shown; device silent -> offline shown
- Network loss shows a connection warning; restore reloads the snapshot
- Map failure leaves the list usable

## Decisions log

| Decision | Choice | Reason |
|---|---|---|
| Web language/framework | TypeScript + React + Vite | Typed shared contract, large ecosystem, fast dev |
| Styling | Tailwind + shadcn/ui | Fast, consistent, owned code |
| Map | MapLibre + OpenFreeMap (OSM) | No key, no cost, GPU rendering for many markers |
| State / validation | Zustand / Zod | Small, simple, safe against bad data |
| Live data | REST snapshot + WebSocket | Starting picture + pushed updates |
| Mobile | PWA student view first; native app (React Native likely) later | One language across web and mobile, undecided until web is stable |
| Hosting | College server (target); local machine as demo fallback | Subject to IT approval |

## Open questions

- Final telemetry contract sign-off (backend + embedded teams)
- Public endpoint / ports available on the college server?
- Real bus IDs and route list
- Auth approach for the dashboard
- Which A7672S variant and whether GNSS comes from the module or the separate receiver

## Notes / issues found

- 2026-12-08 (M0): `API-CONTRACT.md` and `PROGRESS.md` are located in the workspace root (`d:\SMF\`) rather than `docs/`. No `.git` repository is initialized yet.
- 2026-12-08 (M0): `create-vite` v9.4.0 defaulted to TypeScript `~7.0.2` and `oxlint`; TypeScript was pinned to `^5.9.3` for `typescript-eslint` compatibility and ESLint was configured explicitly.
