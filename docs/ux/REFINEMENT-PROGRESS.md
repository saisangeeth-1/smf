# Frontend UX Refinement Progress

Branch: `feat/frontend-ux-refinement`

## Checkpoint Before Motion Enhancements
- **Commit:** `ab03d913015f9fd9a17c0521c0c5f72fbaa4b54d` (`ab03d91`) — `checkpoint: approved UI before motion enhancements`
- **Backup Branch:** `backup/ui-before-motion`
- **Tag:** `v1.0.0-ui-baseline`
- **Rollback Instructions (if needed):**
  ```powershell
  git checkout feat/frontend-ux-refinement
  git reset --hard v1.0.0-ui-baseline
  # or switch directly to backup branch:
  git checkout backup/ui-before-motion
  ```

## Completed Phases
- [x] Audit completed (`docs/ux/REFINEMENT-PLAN.md`)
- [x] **P0–P2 UX Refinement**: Mobile crowding/header truncation, zoom-aware marker scaling, unlayered dark-mode MapLibre chrome, balanced KPI grid, `Rate` fix, skeletons, `REFINEMENT-PROGRESS.md`
- [x] **Motion Engineering**: Motion infrastructure (`web/src/motion/variants.ts`, `RollingDigits.tsx`), 800–1200ms entrance choreography, rolling-digit odometer, shared-element selection (`layoutId`), spring physics & mobile rubber-band/fling bottom sheet, full 19-principle coverage, dark-mode MapLibre attribution fix, and browser verification (`61/61` Vitest, `0` console errors)
