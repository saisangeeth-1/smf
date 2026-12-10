# SJIT Smart Fleet Mobile (Android MVP) — Progress

Branch: `feat/mobile-app`
Directory: `mobile/`

- [x] **M1**: Architecture, core schemas (`zod`), dual-clock `status.ts`, `alerts.ts`, `ingestRules.ts`, `fleetStore.ts`, mock (120 buses) & live `FleetDataSource`, `SecureStore` JWT auth, `AppState` foreground reconnect
- [x] **M2**: Native MapLibre v11 (`Map`, `Camera`, `GeoJSONSource`, `Layer`) + OpenFreeMap light/dark styles, Fleet KPI + virtualized `FlatList`, draggable `BusDetailsSheet`, Alerts tab, Settings tab, LoginModal, 4-tab bottom navigation
- [x] **M3**: Reanimated 4 + Gesture Handler motion (`RollingDigits`, staggered KPI/alerts, `SPRING_SNAPPY`/`SPRING_SHEET`, rubber-band/fling bottom sheet, `useReducedMotion` support)
- [x] **M4**: Skills framework applied (Conductor, Ralph Loop, official MapLibre v11 & Reanimated 4 source checks, manual diff review)
- [x] **M5**: `tsc --noEmit` (`0` errors), `expo lint` (`0` errors, `0` warnings), `tests/core.test.ts` (`3/3` passed), `expo-doctor` (`20/20` passed), and physical Android device `5abce977` verified via Metro/ADB (`android_map.png`, `android_fleet.png`, `android_sheet_fixed.png`)
