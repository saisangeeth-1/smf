import { LogOut, Menu, Moon, PanelLeft, ShieldCheck, Sun } from 'lucide-react'
import type { ThemeMode } from '../hooks/useTheme'
import type { ConnectionStatus } from '../services/FleetDataSource'
import { AlertsBell } from './AlertsBell'
import { ConnectionIndicator } from './ConnectionIndicator'

interface HeaderProps {
  nowMs: number
  connectionStatus: ConnectionStatus
  isMockMode: boolean
  feedStale: boolean
  theme: ThemeMode
  onToggleTheme: () => void
  onOpenMobileMenu: () => void
  fleetPanelOpen: boolean
  onToggleFleetPanel: () => void
  alertsOpen: boolean
  onAlertsOpenChange: (open: boolean) => void
  onLogout?: () => void
}

export function Header({
  nowMs,
  connectionStatus,
  isMockMode,
  feedStale,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  fleetPanelOpen,
  onToggleFleetPanel,
  alertsOpen,
  onAlertsOpenChange,
  onLogout,
}: HeaderProps) {
  return (
    <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-brand-card px-3 py-2.5 sm:px-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-brand-text hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleFleetPanel}
          aria-pressed={fleetPanelOpen}
          aria-label={fleetPanelOpen ? 'Hide fleet list' : 'Show fleet list'}
          title={fleetPanelOpen ? 'Hide fleet list' : 'Show fleet list'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-brand-text hover:bg-slate-50 lg:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <PanelLeft className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold leading-tight text-brand-text sm:text-base dark:text-slate-100">
            <span className="sm:hidden">SJIT Fleet</span>
            <span className="hidden sm:inline">SJIT Smart Fleet Management</span>
          </h1>
          <p className="hidden truncate text-[11px] font-medium text-slate-500 sm:block dark:text-slate-400">
            St. Joseph&apos;s Institute of Technology
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <ConnectionIndicator
          status={connectionStatus}
          isMockMode={isMockMode}
          feedStale={feedStale}
        />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          title={
            theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
          }
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-brand-text transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
          )}
          <span className="hidden md:inline">
            {theme === 'dark' ? 'Light' : 'Dark'}
          </span>
        </button>

        <AlertsBell
          nowMs={nowMs}
          open={alertsOpen}
          onOpenChange={onAlertsOpenChange}
        />

        <div
          className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-brand-text sm:inline-flex dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          title="Transport Admin"
        >
          <ShieldCheck
            className="h-3.5 w-3.5 text-brand-primary dark:text-emerald-400"
            aria-hidden="true"
          />
          <span className="hidden xl:inline">Transport Admin</span>
          <span className="xl:hidden">Admin</span>
        </div>

        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-brand-text transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-accent dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Sign out</span>
          </button>
        )}
      </div>
    </header>
  )
}
