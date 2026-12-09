# AGENTS.md — SJIT Smart Fleet Management (Web Dashboard)

Read this file, `docs/API-CONTRACT.md` and `docs/PROGRESS.md` before changing any code.
If something here conflicts with your assumptions, this file wins.

## 1. What we are building

A web dashboard for monitoring college buses in near real time.
Target: 120 buses, one GPS reading per bus every 5 seconds, Chennai.
Users now: transport administrators. Students/staff views come later.
Mobile apps are NOT part of this repo's current scope.

The MVP must show: live map with moving buses, searchable bus list, bus details,
fleet summary counts, connection state, and correct handling of bad/late/duplicate data.

## 2. Tech stack (fixed — do not swap or add without approval)

| Layer | Choice |
|---|---|
| Language | TypeScript (strict mode) |
| UI | React |
| Build | Vite |
| Styling | Tailwind CSS |
| Components | shadcn/ui, Lucide React icons |
| Map | MapLibre GL JS |
| Map tiles/style | OpenFreeMap (OpenStreetMap data), no API key |
| State | Zustand |
| Validation | Zod |
| Live data | REST snapshot + WebSocket |
| Tests | Vitest (logic only: status, ordering, validation) |

Not used for now: React Router, TanStack Query, Redux, Playwright, Next.js,
Google Maps, Mapbox, any paid or key-gated API.
Install a library only when the current milestone needs it.

## 3. Hard rules

1. Work on ONE milestone at a time (see `docs/PROGRESS.md`). Do not start the next.
2. Never invent backend endpoints or fields. Only use what is in `docs/API-CONTRACT.md`.
   If something is missing, add it under "Open questions" in PROGRESS.md and ask.
3. Never add paid APIs or services. Never add API keys or secrets to client code
   or `VITE_*` env variables (everything in the client bundle is public).
4. Keep the data source swappable: the UI talks to a `FleetDataSource` interface.
   Mock feed and real backend must be interchangeable by config only.
5. Validate every incoming message with Zod. Invalid messages are dropped and logged,
   never rendered and never allowed to crash the UI.
6. Initialise the map ONCE. Update bus positions through a GeoJSON source; never
   recreate the map or remove/re-add all markers on each update.
7. The map must not recentre on updates unless "Follow bus" is switched on.
8. If the map or tiles fail to load, the bus list and details must keep working.
9. Do not store raw GPS in the UI as "corrected". Smoothing/interpolation is visual only.
10. After each milestone: run `npm run typecheck`, `npm run lint`, `npm run test`,
    fix failures, update `docs/PROGRESS.md`, then commit.
11. Keep changes small and focused. No unrelated refactors, no new dependencies
    "just in case", no decorative animation.
12. Do not create pages or sidebar items for features that do not exist yet.

## 4. Status logic (single source of truth: `src/utils/status.ts`)

Two separate clocks. Do not merge them.

- Device contact age = serverNow - `received_at`
- GPS fix age = serverNow - `fix_time`

| Status | Rule (starting thresholds, keep them in one config file) |
|---|---|
| offline | device contact age > 60 s |
| stale | device contact OK, but GPS fix age > 15 s or `gps_valid` = false |
| moving | not offline/stale and speed_kmh > 3 |
| stopped | not offline/stale and speed_kmh <= 3 |

Use the `server_time` from the backend snapshot to compute an offset, so a wrong
laptop clock does not mislabel buses.

## 5. Data handling rules

- Reject: latitude outside -90..90, longitude outside -180..180, NaN/null coordinates,
  speed < 0 or > 200, heading outside 0..360.
- A reading with `gps_valid: false` must NOT move the bus marker; update status only.
- Duplicate: same `device_id` + `sequence` already applied -> ignore.
- Out of order: reading with `fix_time` older than the stored one for that bus -> ignore.
- Device reboot: `sequence` may restart from a low number. Use `fix_time` as the main
  ordering key; use `sequence` only to detect exact duplicates.
- Unknown `bus_id`: show in the list as "Unregistered" rather than dropping it.

## 6. Folder structure

```
web/
  src/
    components/     # shared UI pieces (shadcn lives in components/ui)
    layouts/
    features/
      fleet/        # bus list, summary cards, status badge
      tracking/     # map layer, bus details panel, follow mode
    maps/           # MapLibre setup, GeoJSON helpers
    services/       # FleetDataSource interface, ws client, rest client, mock feed
    stores/         # fleetStore.ts
    hooks/
    types/          # telemetry.ts (Zod schemas + inferred types)
    utils/          # status.ts, format.ts
  tests/
docs/
  API-CONTRACT.md
  PROGRESS.md
simulator/          # standalone script, same payloads as real devices
```

## 7. Conventions

- Files: `PascalCase.tsx` for components, `camelCase.ts` for everything else.
- No `any`. Prefer types inferred from Zod schemas.
- Comments explain WHY, not what.
- Commits: `feat:`, `fix:`, `test:`, `docs:`, `chore:` prefix, one milestone step each.
- Branch per milestone: `feat/<short-name>`; merge only when checks pass.

## 8. Branding & UI/UX Design (M4.3.1)

Primary `#095644`, text `#14243B`, accent `#2563EB`, background `#F3F6FA`, card `#FFFFFF`.
Font: Inter. Accessible contrast. Supports persistent light/dark theme toggle (OpenFreeMap `liberty` / `dark` styles, preserving sources/layers/listeners across style switches).
Use the official college logo only if a proper asset is provided.
Desktop layout: collapsible navigation sidebar (~200–224px), header with `SJIT Smart Fleet Management` / `St. Joseph's Institute of Technology` and generic `Transport Admin` identity, fleet monitoring panel (~300–336px) with 5 summary filter cards + search (bus ID, route, available registration), map-first viewport with floating bottom-right selected vehicle details card (`Copy location`, `Follow bus`, sequence/timestamps/coordinates).
Scope restrictions: no fabricated driver/auth/analytics data, no ETA/geofencing, no unavailable telemetry fields, no empty navigation pages, and registration only displayed when valid metadata exists.

## 9. Known pitfalls to avoid

- OpenRouteService and Nominatim public APIs are NOT for per-reading calls
  (quota/policy). Routes are stored GeoJSON; no reverse geocoding per update.
- "Online" is not the same as "has fresh GPS". Show both.
- On reconnect, reload the REST snapshot first, then resume WebSocket updates.
- Back off on reconnect attempts (1 s, 2 s, 4 s ... max 30 s) to avoid hammering the server.
