import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import { getUnixTime, subDays, subHours } from 'date-fns'
import { ipc } from '../../ipc-mock'
import { useSnapshotStore } from '../../../stores/snapshot-store'
import { LOCAL_CALENDAR_SCENARIOS, type PeriodicBoundaryScenario } from './snapshot-store.fixtures'
import {
  SNAPSHOT_LAST_PERIODIC_AT_KEY,
  DEFAULT_KEEP_SETTING,
  YESTERDAY_OFFSET_HOURS,
  LAST_WEEK_OFFSET_DAYS,
  DAILY_CHECK_TIMESTAMP,
  WEEKLY_CHECK_TIMESTAMP,
  seedSnapshotSettings,
  seedSession,
  resetSnapshotStoreTestState,
  restoreMocksAndTimers,
} from './test-helpers'

beforeEach(() => {
  resetSnapshotStoreTestState()
})
afterEach(() => {
  restoreMocksAndTimers()
})

describe('runPeriodicCheck — daily', () => {
  it('creates a daily snapshot only when crossing a day boundary and updates the marker', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(DAILY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('daily', DEFAULT_KEEP_SETTING)

    const yesterdayEpochSeconds = String(getUnixTime(subHours(now, YESTERDAY_OFFSET_HOURS)))
    let setMarker: string | undefined
    ipc.override('get_setting', () => yesterdayEpochSeconds)
    ipc.overridePayload<{ key: string; value: string }>('set_setting', (payload) => {
      if (payload.key === SNAPSHOT_LAST_PERIODIC_AT_KEY) {
        setMarker = payload.value
      }
      return undefined
    })
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('daily')
    expect(setMarker).toBe(String(getUnixTime(now)))
  })

  it('does NOT create a daily snapshot when the marker is within today', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(DAILY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    ipc.override('get_setting', () => String(getUnixTime(now)))
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('runPeriodicCheck — weekly', () => {
  it('creates a weekly snapshot only when crossing a week boundary and updates the marker', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(WEEKLY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('weekly', DEFAULT_KEEP_SETTING)

    const lastWeekEpochSeconds = String(getUnixTime(subDays(now, LAST_WEEK_OFFSET_DAYS)))
    let setMarker: string | undefined
    ipc.override('get_setting', () => lastWeekEpochSeconds)
    ipc.overridePayload<{ key: string; value: string }>('set_setting', (payload) => {
      if (payload.key === SNAPSHOT_LAST_PERIODIC_AT_KEY) {
        setMarker = payload.value
      }
      return undefined
    })
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('weekly')
    expect(setMarker).toBe(String(getUnixTime(now)))
  })

  it('does NOT create a weekly snapshot when the marker is within the current week', async () => {
    seedSession()
    vi.useFakeTimers()
    const now = new Date(WEEKLY_CHECK_TIMESTAMP)
    vi.setSystemTime(now)
    seedSnapshotSettings('weekly', DEFAULT_KEEP_SETTING)
    ipc.override('get_setting', () => String(getUnixTime(now)))
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('off frequency', () => {
  beforeEach(() => {
    seedSnapshotSettings('off', DEFAULT_KEEP_SETTING)
  })

  it('suppresses periodic snapshots', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.override('get_setting', () => null)
    ipc.override('set_setting', () => undefined)
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })

  it('suppresses on-close snapshots', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().handleAppClose()
    })

    expect(createCalls).not.toHaveBeenCalled()
  })
})

describe('handleAppClose', () => {
  it('creates an onClose snapshot when frequency is not off', async () => {
    seedSession()
    const createCalls = vi.fn()
    ipc.overridePayload<{ triggerType: string }>('create_session_snapshot', (args) => {
      createCalls(args.triggerType)
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().handleAppClose()
    })

    expect(createCalls).toHaveBeenCalledExactlyOnceWith('onClose')
  })
})

describe('runPeriodicCheck — local calendar boundaries', () => {
  async function periodicSnapshotCreated(scenario: PeriodicBoundaryScenario): Promise<boolean> {
    seedSession()
    vi.useFakeTimers()
    vi.setSystemTime(scenario.now)
    seedSnapshotSettings(scenario.frequency, DEFAULT_KEEP_SETTING)
    const markerEpochSeconds = String(getUnixTime(scenario.marker))
    ipc.override('get_setting', () => markerEpochSeconds)
    ipc.override('set_setting', () => undefined)
    const createCalls = vi.fn()
    ipc.override('create_session_snapshot', () => {
      createCalls()
      return 1
    })

    await act(async () => {
      await useSnapshotStore.getState().runPeriodicCheck()
    })

    const wasSnapshotCreated = createCalls.mock.calls.length > 0
    return wasSnapshotCreated
  }

  it('starts a new daily period at local midnight', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.dailyCrossesMidnight)

    expect(created).toBe(true)
  })

  it('stays in the same daily period across a whole local day', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.dailySameDay)

    expect(created).toBe(false)
  })

  it('starts a new weekly period on local Monday', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.weeklyCrossesMonday)

    expect(created).toBe(true)
  })

  it('keeps Monday to Sunday in one weekly period', async () => {
    const created = await periodicSnapshotCreated(LOCAL_CALENDAR_SCENARIOS.weeklyMondayToSunday)

    expect(created).toBe(false)
  })
})
