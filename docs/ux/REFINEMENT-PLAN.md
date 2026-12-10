# SJIT Smart Fleet Management — Frontend UX Refinement Plan

**Audit Baseline:** Branch `feat/frontend-ux-refinement` (`349956f`, `v1.0.0-rc1`, 94 passing tests), audited in `mock` mode with **120 simulated buses** (`0` console errors).

---

## 1. Captured Views (Mock Mode, 120 Buses)

| View | Screenshot Path |
|---|---|
| Desktop `1440x900` Light Mode | `C:\Users\SAI SANGEETH\.gemini\antigravity\brain\43a06c27-a2ce-4ce1-9add-72487cc58775\browser_sandbox\screenshots\step_22_shot_1.png` |
| Desktop `1440x900` Selected Bus (`BUS_001`) + Alerts | `C:\Users\SAI SANGEETH\.gemini\antigravity\brain\43a06c27-a2ce-4ce1-9add-72487cc58775\browser_sandbox\screenshots\step_22_shot_2.png` |
| Desktop `1440x900` Dark Mode | `C:\Users\SAI SANGEETH\.gemini\antigravity\brain\43a06c27-a2ce-4ce1-9add-72487cc58775\browser_sandbox\screenshots\step_24_shot_1.png` |
| Mobile `390x844` Light Mode | `C:\Users\SAI SANGEETH\.gemini\antigravity\brain\43a06c27-a2ce-4ce1-9add-72487cc58775\browser_sandbox\screenshots\step_18_shot_1.png` |

*(Host-verified origin `http://127.0.0.1:4173`; latest host capture at `C:/Users/SAI SANGEETH/.gemini/antigravity/brain/b71f0931-5bec-4918-b34d-bb230fe1c0ba/browser_evidence/43a06c27-a2ce-4ce1-9add-72487cc58775/final_step_24.png`.)*

---

## 2. Existing Animation & Motion Mechanisms

- **Map marker smoothing (`web/src/maps/markerSmoother.ts`, `web/src/maps/FleetMap.tsx`)**:
  - `requestAnimationFrame` loop throttled to ~15 fps (`FleetMap.tsx` L555–630) interpolating bus coordinates/headings over clamped durations (`MIN_ANIMATION_MS = 1000`, `MAX_ANIMATION_MS = 6000` in `markerSmoother.ts` L3–4, L56–60, L145).
- **UI transitions & status cues**:
  - `Sidebar.tsx` L308: `transition-[width] duration-200` for collapse; `animate-pulse` on connecting/amber status dots (L72, L79).
  - `ConnectionIndicator.tsx` L79, L101: `animate-spin` while reconnecting; `transition-transform` (`rotate-180`) on chevron.
  - `Header.tsx`, `AlertsBell.tsx`, `BusList.tsx`, `SummaryCards.tsx`, `BusDetailsPanel.tsx`, `FleetMap.tsx`, `Button.tsx`, `LoginOverlay.tsx`: Tailwind `transition-colors` on hover/focus states.
  - `App.css`: legacy `transition: border-color 0.3s` / `box-shadow 0.3s`.

---

## 3. Top 10 Prioritized Visual & Usability Improvements

| Priority | Improvement | Category | Affected Files |
|---|---|---|---|
| **P0 — 1** | **Fix Mobile `390x844` vertical crowding & header truncation**: Default fleet list collapsed on `< lg` (map-first), cap selected vehicle sheet height with internal scroll so `Follow bus`/`Copy location` stay above fold (`844px`), and move secondary header pills/titles into compact responsive layout so `SJIT Smart Fleet Management` isn't clipped to `"SJIT Sm..."`. | Responsive Layout | `web/src/App.tsx`, `web/src/components/Header.tsx`, `web/src/features/tracking/BusDetailsPanel.tsx` |
| **P0 — 2** | **Mitigate 120-bus marker overlap & boost selected marker visibility**: Enable zoom-dependent GeoJSON clustering or symbol collision/icon-size scaling at low zoom, render selected bus in a top-most symbol layer so adjacent markers don't cover its halo, and ensure high-contrast white/haloing text on dark map tiles. | Map Usability | `web/src/maps/FleetMap.tsx` |
| **P0 — 3** | **Style MapLibre controls, attribution & scrollbars for Dark mode**: Theme `.maplibregl-ctrl-group`, `.maplibregl-ctrl-attrib`, and custom scrollbar track/thumb (`color-scheme: dark` / Tailwind scrollbar utilities) so stark white chrome/scrollbars don't break dark mode contrast. | Dark Mode & Contrast | `web/src/index.css`, `web/src/maps/FleetMap.tsx`, `web/src/features/fleet/BusList.tsx` |
| **P1 — 4** | **Consolidate duplicate route toggles & fix Alerts popover collision**: Remove the redundant `Show routes` checkbox inside the bottom-left Map legend (keep top-left `Hide/Show routes` button), and align/offset the `AlertsBell` popover or map toolbar `z-index` so they don't overlap. | Map Usability & Hierarchy | `web/src/maps/FleetMap.tsx`, `web/src/components/AlertsBell.tsx` |
| **P1 — 5** | **Balance the 5-card Summary KPI grid**: Replace the asymmetric 3+2 stretched layout (`Stale GPS` / `Offline` wider than row 1) with a uniform 5-column compact grid or 2+3 balanced grid with consistent icon alignment across all 5 cards (including `Total`). | Density & Spacing | `web/src/features/fleet/SummaryCards.tsx` |
| **P1 — 6** | **Fix `DemoControlsPopover` `Rate` counter (`0/s`) & disabled button contrast**: Wire/verify the live reading-rate calculation when 120 buses are streaming, and style disabled `Mark all read` in `AlertsBell` with muted grey text matching `Clear`. | Status Visibility & Feedback | `web/src/components/DemoControlsPopover.tsx`, `web/src/components/AlertsBell.tsx` |
| **P1 — 7** | **Standardize speed precision & selected-card bottom clearance**: Format speed consistently (e.g., `18.0 km/h` or `18 km/h` in both `BusList` and `BusDetailsPanel`) and increase bottom offset on `BusDetailsPanel` so it clears the MapLibre attribution bar cleanly at `1440x900`. | Typography & Spacing | `web/src/features/fleet/BusList.tsx`, `web/src/features/tracking/BusDetailsPanel.tsx` |
| **P2 — 8** | **Improve Dark mode route legend dot contrast**: Brighten or add a subtle light ring around the dark-blue `OMR Express` route swatch in dark mode so it remains legible against `#0f172a`. | Status & Contrast | `web/src/maps/FleetMap.tsx` |
| **P2 — 9** | **Add smooth initial map-load placeholder & subtle selection pan option**: Show a lightweight loading skeleton/status pill while OpenFreeMap style/tiles initialize (instead of a 2–3s blank grey canvas) and respect `prefers-reduced-motion` on `animate-pulse`/`animate-spin` and marker smoothing. | Motion, A11y & Perceived Perf | `web/src/maps/FleetMap.tsx`, `web/src/components/ConnectionIndicator.tsx`, `web/src/components/Sidebar.tsx` |
| **P2 — 10** | **Clarify Sidebar `Alerts` / `Map settings` interaction**: Ensure sidebar `Alerts` and `Map settings` either scroll/highlight/open their corresponding popovers unambiguously with clear active-state indicators (`aria-expanded` / focus management), without adding unrequested pages. | Navigation & A11y | `web/src/components/Sidebar.tsx`, `web/src/App.tsx` |
