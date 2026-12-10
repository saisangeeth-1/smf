import {
  AlertTriangle,
  Bell,
  Bus,
  Maximize2,
  MapPin,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react'
import { useState } from 'react'
import type { ThemeMode } from '../hooks/useTheme'
import type { ConnectionStatus } from '../services/FleetDataSource'

interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
  mobileOpen: boolean
  onCloseMobile: () => void
  unreadAlertsCount: number
  onOpenAlerts: () => void
  connectionStatus: ConnectionStatus
  isMockMode: boolean
  feedStale: boolean
  showRoutes: boolean
  onToggleRoutes: (show: boolean) => void
  onFitAllBuses: () => void
  theme: ThemeMode
  onToggleTheme: () => void
  isMapExpanded: boolean
  onToggleMapExpanded: () => void
}

function getSystemStatusMeta(
  connectionStatus: ConnectionStatus,
  isMockMode: boolean,
  feedStale: boolean,
): { label: string; dotClass: string; containerClass: string } {
  if (isMockMode) {
    return {
      label: 'Mock connected',
      dotClass: 'bg-emerald-500',
      containerClass:
        'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
    }
  }

  if (feedStale) {
    return {
      label: 'Feed stale',
      dotClass: 'bg-amber-500',
      containerClass:
        'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
    }
  }

  switch (connectionStatus) {
    case 'connected':
      return {
        label: 'Live connected',
        dotClass: 'bg-emerald-500',
        containerClass:
          'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
      }
    case 'connecting':
      return {
        label: 'Connecting...',
        dotClass: 'bg-slate-400 animate-pulse',
        containerClass:
          'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      }
    case 'reconnecting':
      return {
        label: 'Reconnecting...',
        dotClass: 'bg-amber-500 animate-pulse',
        containerClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
      }
    case 'disconnected':
    default:
      return {
        label: 'Disconnected',
        dotClass: 'bg-red-500',
        containerClass:
          'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70',
      }
  }
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  unreadAlertsCount,
  onOpenAlerts,
  connectionStatus,
  isMockMode,
  feedStale,
  showRoutes,
  onToggleRoutes,
  onFitAllBuses,
  theme,
  onToggleTheme,
  isMapExpanded,
  onToggleMapExpanded,
}: SidebarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const statusMeta = getSystemStatusMeta(
    connectionStatus,
    isMockMode,
    feedStale,
  )

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-slate-200 bg-brand-card dark:border-slate-800 dark:bg-slate-900">
      <div>
        {/* Brand header */}
        <div
          className={`flex items-center border-b border-slate-200 px-2.5 py-3 dark:border-slate-800 ${
            collapsed ? 'justify-center' : 'justify-between gap-1.5'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-primary text-white shadow-xs">
              <Bus className="h-5 w-5" aria-hidden="true" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold leading-tight text-brand-text dark:text-slate-100">
                  SJIT Smart Fleet
                </p>
                <p className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  College Transport
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-brand-text lg:inline-flex dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-brand-text lg:hidden dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Navigation links */}
        <nav aria-label="Main navigation" className="space-y-1 p-2.5">
          <button
            type="button"
            onClick={() => {
              setSettingsOpen(false)
              onCloseMobile()
            }}
            aria-current={!settingsOpen ? 'page' : undefined}
            title={collapsed ? 'Live Tracking' : undefined}
            className={`flex w-full items-center rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors active:scale-[0.98] ${
              collapsed ? 'justify-center' : 'gap-2.5'
            } bg-brand-primary/10 text-brand-primary dark:bg-emerald-950/60 dark:text-emerald-300`}
          >
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Live Tracking</span>}
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenAlerts()
              onCloseMobile()
            }}
            title={collapsed ? 'Alerts' : undefined}
            className={`flex w-full items-center rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition-colors active:scale-[0.98] hover:bg-slate-100 hover:text-brand-text dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
              collapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span>Alerts</span>}
            </span>
            {!collapsed && unreadAlertsCount > 0 && (
              <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            aria-expanded={settingsOpen}
            title={collapsed ? 'Map settings' : undefined}
            className={`flex w-full items-center rounded-lg px-2.5 py-2 text-xs font-medium transition-colors active:scale-[0.98] ${
              collapsed ? 'justify-center' : 'gap-2.5'
            } ${
              settingsOpen
                ? 'bg-slate-100 text-brand-text dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 hover:bg-slate-100 hover:text-brand-text dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Map settings</span>}
          </button>

          {settingsOpen && !collapsed && (
            <div className="mt-1 space-y-2 rounded-lg border border-slate-200 bg-brand-bg p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-brand-text dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Route className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Show routes</span>
                </span>
                <input
                  type="checkbox"
                  checked={showRoutes}
                  onChange={(e) => onToggleRoutes(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-primary"
                />
              </label>

              <button
                type="button"
                onClick={onToggleTheme}
                className="flex w-full items-center justify-between rounded px-1 py-1 text-left text-brand-text hover:bg-slate-200/60 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-1.5">
                  {theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Moon className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  )}
                  <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onFitAllBuses()
                  onCloseMobile()
                }}
                className="flex w-full items-center gap-1.5 rounded px-1 py-1 text-left text-brand-text hover:bg-slate-200/60 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Maximize2 className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>Fit all buses</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleMapExpanded()
                  onCloseMobile()
                }}
                className="flex w-full items-center justify-between rounded px-1 py-1 text-left text-brand-text hover:bg-slate-200/60 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>{isMapExpanded ? 'Exit expanded map' : 'Expand map'}</span>
              </button>
            </div>
          )}
        </nav>
      </div>

      {/* Bottom system/feed status */}
      <div className="border-t border-slate-200 p-2.5 dark:border-slate-800">
        <div
          title={statusMeta.label}
          className={`flex items-center rounded-lg border px-2.5 py-2 text-xs font-medium ${
            collapsed ? 'justify-center' : 'gap-2'
          } ${statusMeta.containerClass}`}
        >
          {feedStale && !isMockMode ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${statusMeta.dotClass}`}
              aria-hidden="true"
            />
          )}
          {!collapsed && <span className="truncate">{statusMeta.label}</span>}
        </div>
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        aria-label="Primary sidebar"
        className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[224px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile/Tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile navigation"
            className="relative z-10 h-full w-[220px] shadow-xl"
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  )
}
