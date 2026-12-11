import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react'
import { useEffect, useState } from 'react'
import { AlertToasts } from './components/AlertToasts'
import { Header } from './components/Header'
import { LoginOverlay } from './components/LoginOverlay'
import { Sidebar } from './components/Sidebar'
import { BusList } from './features/fleet/BusList'
import { SummaryCards } from './features/fleet/SummaryCards'
import { BusDetailsPanel } from './features/tracking/BusDetailsPanel'
import { useNow } from './hooks/useNow'
import { useTheme } from './hooks/useTheme'
import { FleetMap } from './maps/FleetMap'
import {
  detailsCardVariant,
  headerEntrance,
  mapRevealVariant,
  sidebarEntrance,
  SPRING_PANEL,
} from './motion/variants'
import { checkAuthSession, logoutAdmin } from './services/authClient'
import { createFleetDataSource, DATA_SOURCE_MODE } from './services/FleetDataSource'
import { ApiClientError } from './services/restClient'
import { useFleetStore } from './stores/fleetStore'
import { computeBusStatus, type BusStatus } from './utils/status'

export function App() {
  const nowMs = useNow(1000)
  const { theme, toggleTheme } = useTheme()

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [fleetPanelOpen, setFleetPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  )
  const [showRoutes, setShowRoutes] = useState(true)
  const [isMapExpanded, setIsMapExpanded] = useState(false)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [fitAllSignal, setFitAllSignal] = useState(0)
  const [authState, setAuthState] = useState<
    'checking' | 'authenticated' | 'unauthenticated'
  >(DATA_SOURCE_MODE === 'mock' ? 'authenticated' : 'checking')

  const buses = useFleetStore((state) => state.buses)
  const busRoutes = useFleetStore((state) => state.busRoutes)
  const busRouteIds = useFleetStore((state) => state.busRouteIds)
  const busRegistrations = useFleetStore((state) => state.busRegistrations)
  const routes = useFleetStore((state) => state.routes)
  const alerts = useFleetStore((state) => state.alerts)
  const connectionStatus = useFleetStore((state) => state.connectionStatus)
  const feedStale = useFleetStore((state) => state.feedStale)
  const serverOffsetMs = useFleetStore((state) => state.serverOffsetMs)
  const selectedBusId = useFleetStore((state) => state.selectedBusId)
  const followBus = useFleetStore((state) => state.followBus)
  const statusFilter = useFleetStore((state) => state.statusFilter)
  const selectBus = useFleetStore((state) => state.selectBus)
  const setFollowBus = useFleetStore((state) => state.setFollowBus)
  const setStatusFilter = useFleetStore((state) => state.setStatusFilter)

  useEffect(() => {
    if (DATA_SOURCE_MODE === 'mock') {
      return
    }
    let cancelled = false
    checkAuthSession()
      .then((session) => {
        if (cancelled) return
        setAuthState(session ? 'authenticated' : 'unauthenticated')
      })
      .catch(() => {
        if (cancelled) return
        setAuthState('unauthenticated')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (DATA_SOURCE_MODE !== 'mock' && authState !== 'authenticated') {
      return
    }

    const dataSource = createFleetDataSource()
    const store = useFleetStore.getState()
    store.setConnectionStatus(
      DATA_SOURCE_MODE === 'mock' ? 'mock' : 'connecting',
    )
    store.setFeedStale(false)
    if (dataSource.getBusRoutes) {
      store.setBusRoutes(dataSource.getBusRoutes())
    }
    if (dataSource.getBusRouteIds) {
      store.setBusRouteIds(dataSource.getBusRouteIds())
    }
    if (dataSource.getBusRegistrations) {
      store.setBusRegistrations(dataSource.getBusRegistrations())
    }
    if (dataSource.getRoutes) {
      store.setRoutes(dataSource.getRoutes())
    }

    const unsubscribeFleet = dataSource.onFleetChange
      ? dataSource.onFleetChange(
          ({ busIds, busRoutes: nextRoutes, busRouteIds: nextRouteIds }) => {
            const s = useFleetStore.getState()
            s.setBusRoutes(nextRoutes)
            s.setBusRouteIds(nextRouteIds)
            s.pruneBusesToIds(new Set(busIds))
          },
        )
      : undefined

    const unsubscribeBusRoutes = dataSource.onBusRoutesChange
      ? dataSource.onBusRoutesChange((nextRoutes) => {
          useFleetStore.getState().setBusRoutes(nextRoutes)
        })
      : undefined

    const unsubscribeBusRegistrations = dataSource.onBusRegistrationsChange
      ? dataSource.onBusRegistrationsChange((nextRegistrations) => {
          useFleetStore.getState().setBusRegistrations(nextRegistrations)
        })
      : undefined

    const unsubscribeConnection = dataSource.onConnectionStateChange
      ? dataSource.onConnectionStateChange((nextStatus) => {
          useFleetStore.getState().setConnectionStatus(nextStatus)
        })
      : undefined

    const unsubscribeFeedWarning = dataSource.onFeedWarningChange
      ? dataSource.onFeedWarningChange((stale) => {
          useFleetStore.getState().setFeedStale(stale)
        })
      : undefined

    const unsubscribeServerTime = dataSource.onServerTime
      ? dataSource.onServerTime((offsetMs) => {
          useFleetStore.getState().setServerOffsetMs(offsetMs)
        })
      : undefined

    const unsubscribe = dataSource.subscribe((reading) => {
      useFleetStore.getState().ingestReading(reading)
    })
    const unsubscribeErrors = dataSource.onError
      ? dataSource.onError((err) => {
          if (err instanceof ApiClientError && err.status === 401) {
            useFleetStore.getState().clear()
            setAuthState('unauthenticated')
          }
        })
      : undefined
    dataSource.start()

    return () => {
      unsubscribe()
      unsubscribeErrors?.()
      unsubscribeFleet?.()
      unsubscribeBusRoutes?.()
      unsubscribeBusRegistrations?.()
      unsubscribeConnection?.()
      unsubscribeFeedWarning?.()
      unsubscribeServerTime?.()
      dataSource.stop()
    }
  }, [authState])

  // Re-evaluate alert transitions and prune expired toasts on the 1s clock
  useEffect(() => {
    const store = useFleetStore.getState()
    store.evaluateAlerts(nowMs)
    store.pruneExpiredToasts(nowMs)
  }, [nowMs, buses])

  const counts: Record<'total' | BusStatus, number> = {
    total: 0,
    moving: 0,
    stopped: 0,
    stale: 0,
    offline: 0,
  }

  for (const busId of new Set([...Object.keys(busRoutes), ...Object.keys(buses)])) {
    counts.total += 1
    const status = computeBusStatus(buses[busId], nowMs, serverOffsetMs)
    counts[status] += 1
  }

  const routeColours: Record<string, string> = {}
  for (const route of routes) {
    if (route.colour) {
      routeColours[route.id] = route.colour
    }
  }

  const unreadAlertsCount = alerts.reduce(
    (acc, alert) => (alert.read ? acc : acc + 1),
    0,
  )

  const selectedReading = selectedBusId ? (buses[selectedBusId] ?? null) : null
  const selectedRouteName = selectedBusId
    ? (busRoutes[selectedBusId] ?? 'Unregistered')
    : ''
  const selectedRouteId = selectedBusId ? busRouteIds[selectedBusId] : undefined
  const selectedRouteColour = selectedRouteId
    ? routeColours[selectedRouteId]
    : undefined
  const selectedRegistration = selectedBusId
    ? busRegistrations[selectedBusId]
    : undefined

  if (DATA_SOURCE_MODE !== 'mock' && authState === 'checking') {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-brand-bg text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        Checking session...
      </div>
    )
  }

  if (DATA_SOURCE_MODE !== 'mock' && authState === 'unauthenticated') {
    return <LoginOverlay onSuccess={() => setAuthState('authenticated')} />
  }

  function handleLogout() {
    setAuthState('checking')
    useFleetStore.getState().clear()
    void logoutAdmin().finally(() => {
      setAuthState('unauthenticated')
    })
  }

  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <div className="flex h-screen w-full overflow-hidden bg-brand-bg text-brand-text dark:bg-slate-950 dark:text-slate-100">
          {!isMapExpanded && (
            <motion.div
              variants={sidebarEntrance}
              initial="hidden"
              animate="visible"
              className="flex shrink-0"
            >
              <Sidebar
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
                mobileOpen={mobileMenuOpen}
                onCloseMobile={() => setMobileMenuOpen(false)}
                unreadAlertsCount={unreadAlertsCount}
                onOpenAlerts={() => setAlertsOpen(true)}
                connectionStatus={connectionStatus}
                isMockMode={DATA_SOURCE_MODE === 'mock'}
                feedStale={feedStale}
                showRoutes={showRoutes}
                onToggleRoutes={setShowRoutes}
                onFitAllBuses={() => setFitAllSignal((n) => n + 1)}
                theme={theme}
                onToggleTheme={toggleTheme}
                isMapExpanded={isMapExpanded}
                onToggleMapExpanded={() => setIsMapExpanded((prev) => !prev)}
              />
            </motion.div>
          )}

          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <motion.div
              variants={headerEntrance}
              initial="hidden"
              animate="visible"
              className="shrink-0"
            >
              <Header
                nowMs={nowMs}
                connectionStatus={connectionStatus}
                isMockMode={DATA_SOURCE_MODE === 'mock'}
                feedStale={feedStale}
                theme={theme}
                onToggleTheme={toggleTheme}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
                fleetPanelOpen={fleetPanelOpen}
                onToggleFleetPanel={() => setFleetPanelOpen((prev) => !prev)}
                alertsOpen={alertsOpen}
                onAlertsOpenChange={setAlertsOpen}
                onLogout={DATA_SOURCE_MODE === 'live' ? handleLogout : undefined}
              />
            </motion.div>

        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Fleet monitoring panel */}
          {!isMapExpanded && (
            <section
              aria-label="Fleet monitoring"
              className={`${
                fleetPanelOpen ? 'flex' : 'hidden lg:flex'
              } max-h-[44vh] shrink-0 flex-col border-b border-slate-200 bg-brand-card lg:max-h-none lg:w-[316px] lg:border-r lg:border-b-0 xl:w-[336px] dark:border-slate-800 dark:bg-slate-900`}
            >
              <div className="border-b border-slate-200 p-3 dark:border-slate-800">
                <SummaryCards
                  counts={counts}
                  activeFilter={statusFilter}
                  onSelectFilter={setStatusFilter}
                />
              </div>

              <BusList
                buses={buses}
                busRoutes={busRoutes}
                busRouteIds={busRouteIds}
                busRegistrations={busRegistrations}
                routeColours={routeColours}
                selectedBusId={selectedBusId}
                statusFilter={statusFilter}
                nowMs={nowMs}
                serverOffsetMs={serverOffsetMs}
                onSelectBus={(busId) => {
                  selectBus(busId)
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setFleetPanelOpen(false)
                  }
                }}
              />
            </section>
          )}

          {/* Main map + floating desktop vehicle details */}
          <motion.div
            variants={mapRevealVariant}
            initial="hidden"
            animate="visible"
            className="relative min-h-[260px] flex-1 overflow-hidden"
          >
            <FleetMap
              nowMs={nowMs}
              theme={theme}
              showRoutes={showRoutes}
              onToggleRoutes={setShowRoutes}
              isMapExpanded={isMapExpanded}
              onToggleMapExpanded={() => setIsMapExpanded((prev) => !prev)}
              fitAllSignal={fitAllSignal}
            />

            <AnimatePresence mode="wait">
              {selectedReading && (
                <motion.div
                  key={selectedReading.bus_id}
                  variants={detailsCardVariant}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  className="pointer-events-none hidden lg:absolute lg:right-3 lg:bottom-11 lg:z-20 lg:block"
                >
                  <BusDetailsPanel
                    reading={selectedReading}
                    routeName={selectedRouteName}
                    routeId={selectedRouteId}
                    routeColour={selectedRouteColour}
                    registration={selectedRegistration}
                    followBus={followBus}
                    nowMs={nowMs}
                    serverOffsetMs={serverOffsetMs}
                    onToggleFollow={setFollowBus}
                    onClearSelection={() => selectBus(null)}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Mobile / tablet compact bottom vehicle details panel with rubber-band drag & fling-to-close */}
          <AnimatePresence>
            {selectedReading && (
              <motion.div
                key={`mobile-${selectedReading.bus_id}`}
                variants={detailsCardVariant}
                initial="hidden"
                animate="visible"
                exit="exit"
                drag="y"
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0.08, bottom: 0.35 }}
                transition={SPRING_PANEL}
                onDragEnd={(_e, info) => {
                  if (info.offset.y > 70 || info.velocity.y > 300) {
                    selectBus(null)
                  }
                }}
                className="max-h-[38vh] shrink-0 snap-y overflow-y-auto border-t border-slate-200 bg-brand-card p-2.5 lg:hidden dark:border-slate-800 dark:bg-slate-900"
              >
                <div
                  className="mx-auto mb-1.5 h-1 w-9 rounded-full bg-slate-300 dark:bg-slate-700"
                  aria-hidden="true"
                />
                <BusDetailsPanel
                  reading={selectedReading}
                  routeName={selectedRouteName}
                  routeId={selectedRouteId}
                  routeColour={selectedRouteColour}
                  registration={selectedRegistration}
                  followBus={followBus}
                  nowMs={nowMs}
                  serverOffsetMs={serverOffsetMs}
                  onToggleFollow={setFollowBus}
                  onClearSelection={() => selectBus(null)}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      <AlertToasts />
        </div>
      </LayoutGroup>
    </MotionConfig>
  )
}

export default App
