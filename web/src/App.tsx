import { useEffect } from 'react'
import { FleetMap } from './maps/FleetMap'
import { createFleetDataSource } from './services/FleetDataSource'
import { useFleetStore } from './stores/fleetStore'

export function App() {
  useEffect(() => {
    const dataSource = createFleetDataSource()
    const unsubscribe = dataSource.subscribe((reading) => {
      useFleetStore.getState().ingestReading(reading)
    })
    dataSource.start()

    return () => {
      unsubscribe()
      dataSource.stop()
    }
  }, [])

  return (
    <div className="flex h-screen flex-col bg-brand-bg text-brand-text">
      <header className="flex items-center border-b border-slate-200 bg-brand-card px-5 py-3">
        <h1 className="text-lg font-semibold text-brand-primary">
          SJIT Smart Fleet
        </h1>
      </header>
      <main className="flex-1">
        <FleetMap />
      </main>
    </div>
  )
}

export default App
