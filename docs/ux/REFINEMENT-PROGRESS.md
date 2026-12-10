# Frontend UX Refinement Progress

Branch: `feat/frontend-ux-refinement`

- [x] Audit completed (`docs/ux/REFINEMENT-PLAN.md`)
- [x] **P0**: Mobile crowding/header truncation, zoom-aware marker scaling + selected sort-key, unlayered dark-mode MapLibre chrome & dark scrollbars
- [x] **P1**: Removed duplicate route toggle, Alerts popover positioning & disabled contrast, balanced Total Fleet + 2x2 KPI grid + interruptible rolling numbers, DemoControls `Rate` fix (`Measuring…` -> `24/s`), `x.x km/h` speed precision & detail card clearance
- [x] **P2**: Initial map loading skeleton, origin-aware popover transitions, route legend dot contrast, sidebar `aria-current` & active feedback, status-change highlight, `prefers-reduced-motion`
- [x] Verification: `typecheck`, `lint`, `60/60` Vitest, `build`, and browser verification (`1440x900` light/dark, selected+alerts, `390x844` mobile)
