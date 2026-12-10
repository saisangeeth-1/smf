import { RotateCcw, WifiOff } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { popoverVariant } from '../motion/variants'
import {
  getMockSettings,
  resetMockSettings,
  subscribeMockSettings,
  triggerNetworkDrop,
  updateMockSettings,
  type FleetSizeOption,
  type MockSettings,
  type PlaybackSpeed,
} from '../services/mockSettings'
import { useFleetStore } from '../stores/fleetStore'
import { Button } from './ui/Button'

interface DemoControlsPopoverProps {
  onClose: () => void
  anchorRef: React.RefObject<HTMLButtonElement | null>
}

const FLEET_SIZES: FleetSizeOption[] = [10, 30, 60, 120]
const PLAYBACK_SPEEDS: PlaybackSpeed[] = [1, 2, 5]

const FAULT_TOGGLES: Array<{
  key: keyof Pick<
    MockSettings,
    | 'duplicatePackets'
    | 'outOfOrderPackets'
    | 'invalidCoordinates'
    | 'gpsInvalidPeriods'
    | 'silentBus'
  >
  label: string
}> = [
  { key: 'duplicatePackets', label: 'Duplicate packets' },
  { key: 'outOfOrderPackets', label: 'Delayed out-of-order packets' },
  { key: 'invalidCoordinates', label: 'Invalid coordinates' },
  { key: 'gpsInvalidPeriods', label: 'GPS invalid periods' },
  { key: 'silentBus', label: 'Silent bus' },
]

export function DemoControlsPopover({
  onClose,
  anchorRef,
}: DemoControlsPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const [settings, setSettings] = useState<MockSettings>(() => getMockSettings())
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [readingsPerSec, setReadingsPerSec] = useState<number | null>(null)

  const counters = useFleetStore((state) => state.counters)
  const busCount = useFleetStore((state) => Object.keys(state.buses).length)
  const sampleHistoryRef = useRef<Array<{ timeMs: number; accepted: number }>>([])

  useEffect(() => {
    return subscribeMockSettings((next) => setSettings(next))
  }, [])

  // Update rolling 5s average readings/sec and network-drop countdown every 1s while open
  useEffect(() => {
    sampleHistoryRef.current = [
      { timeMs: Date.now(), accepted: useFleetStore.getState().counters.accepted },
    ]
    const id = setInterval(() => {
      const now = Date.now()
      const currentAccepted = useFleetStore.getState().counters.accepted
      const history = sampleHistoryRef.current
      history.push({ timeMs: now, accepted: currentAccepted })
      while (history.length > 6) {
        history.shift()
      }
      const oldest = history[0]
      const elapsedSec = (now - oldest.timeMs) / 1000
      if (elapsedSec >= 0.8) {
        const delta = Math.max(0, currentAccepted - oldest.accepted)
        setReadingsPerSec(Math.round(delta / elapsedSec))
      }
      setNowMs(now)
    }, 1000)
    return () => clearInterval(id)
  }, [])

  // Close on outside click and Escape
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (
        popoverRef.current &&
        target &&
        !popoverRef.current.contains(target) &&
        anchorRef.current &&
        !anchorRef.current.contains(target)
      ) {
        onClose()
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        anchorRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, anchorRef])

  const dropRemainingSec =
    settings.networkDropUntilMs !== null
      ? Math.max(0, Math.ceil((settings.networkDropUntilMs - nowMs) / 1000))
      : 0
  const isNetworkDropped = dropRemainingSec > 0

  return (
    <motion.div
      ref={popoverRef}
      variants={popoverVariant}
      initial="hidden"
      animate="visible"
      exit="exit"
      style={{ transformOrigin: 'top right' }}
      role="dialog"
      aria-label="Demo controls"
      className="absolute top-full right-0 z-50 mt-2 w-[calc(100vw-1.5rem)] max-w-sm rounded-xl border border-slate-200 bg-brand-card p-4 text-sm text-brand-text shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-slate-800">
        <h2 className="font-semibold text-brand-primary dark:text-emerald-400">Demo controls</h2>
        <button
          type="button"
          onClick={() => resetMockSettings()}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-brand-text focus-visible:outline-2 focus-visible:outline-brand-accent dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      <div className="mt-3 space-y-3.5">
        {/* Fleet size */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500">
            Fleet size
          </p>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Fleet size">
            {FLEET_SIZES.map((size) => {
              const active = settings.busCount === size
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateMockSettings({ busCount: size })}
                  className={`rounded-md border px-2 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-brand-accent ${
                    active
                      ? 'border-brand-primary bg-brand-primary text-white dark:border-emerald-600 dark:bg-emerald-700'
                      : 'border-slate-200 bg-white text-brand-text hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {size}
                </button>
              )
            })}
          </div>
        </div>

        {/* Playback speed */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500">
            Playback speed
          </p>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Playback speed">
            {PLAYBACK_SPEEDS.map((speed) => {
              const active = settings.playbackSpeed === speed
              return (
                <button
                  key={speed}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateMockSettings({ playbackSpeed: speed })}
                  className={`rounded-md border px-2 py-1 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-brand-accent ${
                    active
                      ? 'border-brand-primary bg-brand-primary text-white dark:border-emerald-600 dark:bg-emerald-700'
                      : 'border-slate-200 bg-white text-brand-text hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {speed}x
                </button>
              )
            })}
          </div>
        </div>

        {/* Fault toggles */}
        <div>
          <p className="mb-1.5 text-xs font-medium text-slate-500">
            Fault injection
          </p>
          <div className="space-y-1.5">
            {FAULT_TOGGLES.map(({ key, label }) => (
              <label
                key={key}
                className="flex cursor-pointer items-center justify-between gap-2 rounded px-1 py-0.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={settings[key]}
                  onChange={(e) =>
                    updateMockSettings({ [key]: e.target.checked })
                  }
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-brand-primary"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Simulate network drop */}
        <div>
          <Button
            variant="outline"
            onClick={() => {
              triggerNetworkDrop(20_000)
              setNowMs(Date.now())
            }}
            disabled={isNetworkDropped}
            className="w-full text-xs"
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Simulate network drop (20s)</span>
          </Button>
          {isNetworkDropped && (
            <p
              role="status"
              className="mt-1.5 text-center text-xs font-medium tabular-nums text-amber-700"
            >
              Network drop active ({dropRemainingSec}s)
            </p>
          )}
        </div>

        {/* Live stats */}
        <div className="rounded-lg border border-slate-200 bg-brand-bg p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Rate</span>
              <span className="font-medium tabular-nums">
                {readingsPerSec === null ? 'Measuring…' : `${readingsPerSec}/s`}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Buses</span>
              <span className="font-medium tabular-nums">{busCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Invalid</span>
              <span className="font-medium tabular-nums">
                {counters.invalid}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Duplicate</span>
              <span className="font-medium tabular-nums">
                {counters.duplicate}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Out-of-order</span>
              <span className="font-medium tabular-nums">
                {counters.outOfOrder}
              </span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
