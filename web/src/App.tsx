import { useEffect } from 'react'
import { AlertsBell } from './components/AlertsBell'
import { AlertToasts } from './components/AlertToasts'
import { ConnectionIndicator } from './components/ConnectionIndicator'
import { Card } from './components/ui/Card'
import { BusList } from './features/fleet/BusList'
import { SummaryCards } from './features/fleet/SummaryCards'
import { BusDetailsPanel } from './features/tracking/BusDetailsPanel'
import { useNow } from './hooks/useNow'
import { FleetMap } from './maps/FleetMap'
import { createFleetDataSource, DATA_SOURCE_MODE } from './services/FleetDataSource'
import { useFleetStore } from './stores/fleetStore'
import { computeBusStatus, type BusStatus } from './utils/status'

export function App() {
  const nowMs = useNow(1000)

  const buses = useFleetStore((state) => state.buses)
  const busRoutes = useFleetStore((state) => state.busRoutes)
  const busRouteIds = useFleetStore((state) => state.busRouteIds)
  const routes = useFleetStore((state) => state.routes)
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
    if (dataSource.getRoutes) {
      store.setRoutes(dataSource.getRoutes())
    }

    const unsubscribeFleet = dataSource.onFleetChange
      ? dataSource.onFleetChange(({ busIds, busRoutes: nextRoutes, busRouteIds: nextRouteIds }) => {
          const s = useFleetStore.getState()
          s.setBusRoutes(nextRoutes)
          s.setBusRouteIds(nextRouteIds)
          s.pruneBusesToIds(new Set(busIds))
        })
      : undefined

    const unsubscribeBusRoutes = dataSource.onBusRoutesChange
      ? dataSource.onBusRoutesChange((nextRoutes) => {
          useFleetStore.getState().setBusRoutes(nextRoutes)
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
    dataSource.start()

    return () => {
      unsubscribe()
      unsubscribeFleet?.()
      unsubscribeBusRoutes?.()
      unsubscribeConnection?.()
      unsubscribeFeedWarning?.()
      unsubscribeServerTime?.()
      dataSource.stop()
    }
  }, [])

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

  for (const reading of Object.values(buses)) {
    counts.total += 1
    const status = computeBusStatus(reading, nowMs, serverOffsetMs)
    counts[status] += 1
  }

  const routeColours: Record<string, string> = {}
  for (const route of routes) {
    if (route.colour) {
      routeColours[route.id] = route.colour
    }
  }

  const selectedReading = selectedBusId ? (buses[selectedBusId] ?? null) : null
  const selectedRouteName = selectedBusId
    ? (busRoutes[selectedBusId] ?? 'Unregistered')
    : ''
  const selectedRouteColour = selectedBusId
    ? routeColours[busRouteIds[selectedBusId] ?? '']
    : undefined

  return (
    <div className="flex min-h-screen flex-col bg-brand-bg text-brand-text lg:h-screen lg:overflow-hidden">
      <header className="flex items-center justify-between border-b border-slate-200 bg-brand-card px-4 py-3 sm:px-5">
        <h1 className="text-lg font-semibold text-brand-primary">
          SJIT Smart Fleet
        </h1>
        <div className="flex items-center gap-2">
          <AlertsBell nowMs={nowMs} />
          <ConnectionIndicator
            status={connectionStatus}
            isMockMode={DATA_SOURCE_MODE === 'mock'}
            feedStale={feedStale}
          />
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4 lg:min-h-0">
        <SummaryCards
          counts={counts}
          activeFilter={statusFilter}
          onSelectFilter={setStatusFilter}
        />

        <main className="grid grid-cols-1 gap-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[280px_1fr_300px]">
          <div className="max-h-72 lg:h-full lg:max-h-none lg:min-h-0">
            <BusList
              buses={buses}
              busRoutes={busRoutes}
              busRouteIds={busRouteIds}
              routeColours={routeColours}
              selectedBusId={selectedBusId}
              statusFilter={statusFilter}
              nowMs={nowMs}
              serverOffsetMs={serverOffsetMs}
              onSelectBus={selectBus}
            />
          </div>

          <Card className="h-[360px] overflow-hidden lg:h-full lg:min-h-0">
            <FleetMap nowMs={nowMs} />
          </Card>

          <div className="lg:h-full lg:min-h-0">
            <BusDetailsPanel
              reading={selectedReading}
              routeName={selectedRouteName}
              routeColour={selectedRouteColour}
              followBus={followBus}
              nowMs={nowMs}
              serverOffsetMs={serverOffsetMs}
              onToggleFollow={setFollowBus}
              onClearSelection={() => selectBus(null)}
            />
          </div>
        </main>
      </div>
      <AlertToasts />
    </div>
  )
}

export default App
