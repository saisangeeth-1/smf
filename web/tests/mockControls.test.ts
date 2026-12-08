import { beforeEach, describe, expect, it } from 'vitest'
import { reconcileSimulatedBuses } from '../src/services/mockFleetDataSource'
import {
  DEFAULT_MOCK_SETTINGS,
  getMockSettings,
  resetMockSettings,
  triggerNetworkDrop,
  updateMockSettings,
} from '../src/services/mockSettings'
import { useFleetStore } from '../src/stores/fleetStore'

describe('mock demo controls', () => {
  beforeEach(() => {
    resetMockSettings()
    useFleetStore.getState().clear()
  })

  it('adds and removes buses cleanly while keeping BUS_001.. IDs stable', () => {
    const initial = reconcileSimulatedBuses([], 10)
    expect(initial.buses).toHaveLength(10)
    expect(initial.buses[0].busId).toBe('BUS_001')
    expect(initial.buses[9].busId).toBe('BUS_010')

    const scaledUp = reconcileSimulatedBuses(initial.buses, 30)
    expect(scaledUp.buses).toHaveLength(30)
    expect(scaledUp.added).toHaveLength(20)
    expect(scaledUp.removedIds).toHaveLength(0)
    expect(scaledUp.buses[0].busId).toBe('BUS_001')
    expect(scaledUp.buses[29].busId).toBe('BUS_030')

    const scaledMax = reconcileSimulatedBuses(scaledUp.buses, 120)
    expect(scaledMax.buses).toHaveLength(120)
    expect(scaledMax.buses[119].busId).toBe('BUS_120')

    const scaledDown = reconcileSimulatedBuses(scaledMax.buses, 10)
    expect(scaledDown.buses).toHaveLength(10)
    expect(scaledDown.removedIds).toHaveLength(110)
    expect(scaledDown.removedIds[0]).toBe('BUS_011')
    expect(scaledDown.removedIds[109]).toBe('BUS_120')
    expect(scaledDown.buses[9].busId).toBe('BUS_010')
  })

  it('resets mock settings back to defaults', () => {
    updateMockSettings({
      busCount: 120,
      duplicatePackets: true,
      outOfOrderPackets: true,
      invalidCoordinates: true,
      gpsInvalidPeriods: true,
      silentBus: true,
      playbackSpeed: 5,
    })
    triggerNetworkDrop(20_000)

    expect(getMockSettings().busCount).toBe(120)
    expect(getMockSettings().playbackSpeed).toBe(5)
    expect(getMockSettings().networkDropUntilMs).not.toBeNull()

    const reset = resetMockSettings()
    expect(reset).toEqual(DEFAULT_MOCK_SETTINGS)
    expect(getMockSettings()).toEqual(DEFAULT_MOCK_SETTINGS)
  })

  it('prunes removed buses from store, trails, and selectedBusId', () => {
    const store = useFleetStore.getState()
    const iso = '2026-12-08T05:00:00Z'

    for (const id of ['BUS_001', 'BUS_011']) {
      store.ingestReading({
        schema_version: 1,
        bus_id: id,
        device_id: `DEV_${id.slice(4)}`,
        sequence: 1,
        latitude: 12.9,
        longitude: 80.2,
        speed_kmh: 30,
        heading_deg: 90,
        gps_valid: true,
        fix_time: iso,
        received_at: iso,
      })
    }

    store.selectBus('BUS_011')
    store.setFollowBus(true)
    store.pruneBusesToIds(new Set(['BUS_001']))

    const after = useFleetStore.getState()
    expect(Object.keys(after.buses)).toEqual(['BUS_001'])
    expect(after.trails['BUS_011']).toBeUndefined()
    expect(after.selectedBusId).toBeNull()
    expect(after.followBus).toBe(false)
  })
})
