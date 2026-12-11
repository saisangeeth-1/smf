# SJIT Smart Fleet Mobile (Android MVP) — Progress

## M7 standalone Android

The local ARM64 release build and USB testing instructions are recorded in the release guide. [M7 laptop release guide](../M7-LAPTOP-RELEASE.md)


Branch: `feat/mobile-app`
Directory: `mobile/`

- [x] **M1**: Architecture, core schemas (`zod`), dual-clock `status.ts`, `alerts.ts`, `ingestRules.ts`, `fleetStore.ts`, mock (120 buses) & live `FleetDataSource`, `SecureStore` JWT auth, `AppState` foreground reconnect
- [x] **M2**: Native MapLibre v11 (`Map`, `Camera`, `GeoJSONSource`, `Layer`) + OpenFreeMap light/dark styles, Fleet KPI + virtualized `FlatList`, draggable `BusDetailsSheet`, Alerts tab, Settings tab, LoginModal, 4-tab bottom navigation
- [x] **M3**: Reanimated 4 + Gesture Handler motion (`RollingDigits`, staggered KPI/alerts, `SPRING_SNAPPY`/`SPRING_SHEET`, rubber-band/fling bottom sheet, `useReducedMotion` support)
- [x] **M4**: Skills framework applied (Conductor, Ralph Loop, official MapLibre v11 & Reanimated 4 source checks, manual diff review)
- [x] **M5**: `tsc --noEmit` (`0` errors), `expo lint` (`0` errors, `0` warnings), `tests/core.test.ts` (`3/3` passed), `expo-doctor` (`20/20` passed), and physical Android device `5abce977` verified via Metro/ADB (`android_map.png`, `android_fleet.png`, `android_sheet_fixed.png`)
- [x] **M5 Refinement (`feat/mobile-ux-refinement`)**:
  - **Defect fixes**: Dynamic map header bus count (`Mock · 10 buses` / `Mock · 120 buses`) synced via Zustand (`mockFleetSize`, `mockPlaybackSpeed`); `StatusBar` (`expo-status-bar`) + `SystemUI.setBackgroundColorAsync` contrast in light & dark modes; 4 bundled 64×64 directional bus marker PNGs (`bus-moving.png`, `bus-stopped.png`, `bus-stale.png`, `bus-offline.png`) rendered via MapLibre `<Images>` + `SymbolLayer` (`icon-rotate`, zoom-interpolated `icon-size`, zero glyph 404s); explicit `"Demo routes (straight-line)"` badge; confirmed top-right grey gear overlay is `expo-dev-client` dev menu (not app code).
  - **UI & motion polish**: 15fps `requestAnimationFrame` `markerSmoother.ts` (shortest-path heading interpolation, skipping `stale`/`offline` and `reducedMotion`), `Total Fleet` banner + `2x2` status grid + 4-row loading skeleton in `Fleet`, severity left borders & disabled action states in `Alerts`, `48dp` map controls and `BusDetailsSheet` action buttons, coordinated `0ms` / `80ms` entrance choreography.
  - **Verification**: `tsc --noEmit` (`0` errors), `expo lint` (`0` errors, `0` warnings), `vitest` (`4/4` passed), `expo-doctor` (`20/20` passed), and physical Android device `5abce977` verified via Metro/ADB (`m5_map_dark.png`, `m5_map_10.png`, `m5_map_light_10.png`, `m5_fleet_dark.png`, `m5_fleet_light_10.png`, `m5_alerts_dark.png`, `m5_settings_dark.png`, `m5_settings_light.png`).
