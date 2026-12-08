export type FleetSizeOption = 10 | 30 | 60 | 120
export type PlaybackSpeed = 1 | 2 | 5

export interface MockSettings {
  busCount: FleetSizeOption
  duplicatePackets: boolean
  outOfOrderPackets: boolean
  invalidCoordinates: boolean
  gpsInvalidPeriods: boolean
  silentBus: boolean
  playbackSpeed: PlaybackSpeed
  networkDropUntilMs: number | null
}

export const DEFAULT_MOCK_SETTINGS: MockSettings = {
  busCount: 10,
  duplicatePackets: false,
  outOfOrderPackets: false,
  invalidCoordinates: false,
  gpsInvalidPeriods: false,
  silentBus: false,
  playbackSpeed: 1,
  networkDropUntilMs: null,
}

type SettingsListener = (settings: MockSettings) => void

let currentSettings: MockSettings = { ...DEFAULT_MOCK_SETTINGS }
const listeners = new Set<SettingsListener>()

export function getMockSettings(): MockSettings {
  return currentSettings
}

export function updateMockSettings(patch: Partial<MockSettings>): MockSettings {
  currentSettings = { ...currentSettings, ...patch }
  for (const listener of listeners) {
    listener(currentSettings)
  }
  return currentSettings
}

export function triggerNetworkDrop(durationMs = 20_000): MockSettings {
  return updateMockSettings({
    networkDropUntilMs: Date.now() + durationMs,
  })
}

export function resetMockSettings(): MockSettings {
  currentSettings = { ...DEFAULT_MOCK_SETTINGS }
  for (const listener of listeners) {
    listener(currentSettings)
  }
  return currentSettings
}

export function subscribeMockSettings(listener: SettingsListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
