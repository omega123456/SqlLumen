import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  COMMAND_PALETTE_RECENTS_MAX_PER_PROFILE,
  useCommandPaletteRecentsStore,
} from '../../stores/command-palette-recents-store'
import { SETTINGS_DEFAULTS } from '../../stores/settings-store'

const PROFILE_ONE_ID = 'profile-1'
const PROFILE_TWO_ID = 'profile-2'
const RECENTS_SETTING_KEY = 'commandPalette.recents'
const EXTRA_RECENT_COUNT = 2
const MINUTE_PAD_WIDTH = 2
const BASE_TIMESTAMP = '2026-06-06T12:00:00.000Z'

function minuteTimestamp(minuteOffset: number): string {
  return `2026-06-06T12:${String(minuteOffset).padStart(MINUTE_PAD_WIDTH, '0')}:00.000Z`
}

const mockGetSetting = vi.fn<(key: string) => string | null>(() => null)
const mockSetSetting = vi.fn<(key: string, value: string) => Promise<void>>(() => Promise.resolve())
const mockLogFrontend = vi.fn<(level: string, message: string) => void>(() => undefined)

describe('useCommandPaletteRecentsStore', () => {
  beforeEach(() => {
    useCommandPaletteRecentsStore.setState({
      recentsByProfile: {},
      isInitialized: false,
    })

    mockGetSetting.mockReset()
    mockSetSetting.mockReset()
    mockLogFrontend.mockReset()

    mockGetSetting.mockReturnValue(null)
    mockSetSetting.mockResolvedValue(undefined)

    ipc.override('get_setting', (args) =>
      mockGetSetting(String((args as Record<string, unknown>)?.key ?? ''))
    )
    ipc.overridePayload('set_setting', (args) =>
      mockSetSetting(String(args?.key ?? ''), String(args?.value ?? ''))
    )
    ipc.overridePayload('log_frontend', (args) => {
      const payload = args
      mockLogFrontend(String(payload.level), String(payload.message))
      return undefined
    })
  })

  it('adds a default for commandPalette.recents without exposing it via settings sections', () => {
    expect(SETTINGS_DEFAULTS[RECENTS_SETTING_KEY]).toBe('{}')
  })

  it('loads persisted recents from settings', async () => {
    mockGetSetting.mockReturnValue(
      JSON.stringify({
        [PROFILE_ONE_ID]: [
          {
            database: 'analytics',
            objectType: 'table',
            name: 'users',
            lastUsedAt: BASE_TIMESTAMP,
          },
        ],
      })
    )

    await useCommandPaletteRecentsStore.getState().initializeFromBackend()

    expect(useCommandPaletteRecentsStore.getState().isInitialized).toBe(true)
    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_ONE_ID)).toEqual([
      {
        database: 'analytics',
        objectType: 'table',
        name: 'users',
        lastUsedAt: BASE_TIMESTAMP,
      },
    ])
  })

  it('tolerates malformed JSON during load', async () => {
    mockGetSetting.mockReturnValue('{not-json')

    await useCommandPaletteRecentsStore.getState().initializeFromBackend()

    expect(useCommandPaletteRecentsStore.getState().isInitialized).toBe(true)
    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_ONE_ID)).toEqual([])
    expect(mockLogFrontend).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('[command-palette-recents-store] Failed to parse recents:')
    )
  })

  it('orders newest first and deduplicates matching selections', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(BASE_TIMESTAMP))

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
      database: 'analytics',
      objectType: 'table',
      name: 'users',
    })

    const firstUpdateTimestamp = minuteTimestamp(1)
    vi.setSystemTime(new Date(firstUpdateTimestamp))

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
      database: 'analytics',
      objectType: 'view',
      name: 'active_users',
    })

    const secondUpdateTimestamp = minuteTimestamp(EXTRA_RECENT_COUNT)
    vi.setSystemTime(new Date(secondUpdateTimestamp))

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
      database: 'analytics',
      objectType: 'table',
      name: 'users',
    })

    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_ONE_ID)).toEqual([
      {
        database: 'analytics',
        objectType: 'table',
        name: 'users',
        lastUsedAt: secondUpdateTimestamp,
      },
      {
        database: 'analytics',
        objectType: 'view',
        name: 'active_users',
        lastUsedAt: firstUpdateTimestamp,
      },
    ])

    vi.useRealTimers()
  })

  it('caps recents per profile and keeps profiles isolated', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(BASE_TIMESTAMP))

    const totalRecorded = COMMAND_PALETTE_RECENTS_MAX_PER_PROFILE + EXTRA_RECENT_COUNT
    for (let index = 0; index < totalRecorded; index += 1) {
      vi.setSystemTime(new Date(minuteTimestamp(index)))
      useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
        database: 'analytics',
        objectType: 'table',
        name: `table_${index}`,
      })
    }

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_TWO_ID, {
      database: 'sales',
      objectType: 'procedure',
      name: 'refresh_rollup',
    })

    const expectedProfileOneRecents = Array.from(
      { length: COMMAND_PALETTE_RECENTS_MAX_PER_PROFILE },
      (_, position) => {
        const index = totalRecorded - 1 - position
        return {
          database: 'analytics',
          objectType: 'table' as const,
          name: `table_${index}`,
          lastUsedAt: minuteTimestamp(index),
        }
      }
    )

    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_ONE_ID)).toEqual(
      expectedProfileOneRecents
    )
    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_TWO_ID)).toEqual([
      {
        database: 'sales',
        objectType: 'procedure',
        name: 'refresh_rollup',
        lastUsedAt: minuteTimestamp(totalRecorded - 1),
      },
    ])

    vi.useRealTimers()
  })

  it('persists updates fire-and-forget', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(BASE_TIMESTAMP))

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
      database: 'analytics',
      objectType: 'trigger',
      name: 'users_after_insert',
    })

    expect(mockSetSetting).toHaveBeenCalledWith(
      RECENTS_SETTING_KEY,
      JSON.stringify({
        [PROFILE_ONE_ID]: [
          {
            database: 'analytics',
            objectType: 'trigger',
            name: 'users_after_insert',
            lastUsedAt: BASE_TIMESTAMP,
          },
        ],
      })
    )

    vi.useRealTimers()
  })

  it('logs persistence errors without rolling back in-memory state', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(BASE_TIMESTAMP))
    mockSetSetting.mockRejectedValueOnce(new Error('persist failed'))

    useCommandPaletteRecentsStore.getState().recordSelection(PROFILE_ONE_ID, {
      database: 'analytics',
      objectType: 'function',
      name: 'normalize_name',
    })

    await vi.runAllTimersAsync()

    expect(useCommandPaletteRecentsStore.getState().getRecents(PROFILE_ONE_ID)).toEqual([
      {
        database: 'analytics',
        objectType: 'function',
        name: 'normalize_name',
        lastUsedAt: BASE_TIMESTAMP,
      },
    ])
    expect(mockLogFrontend).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('[command-palette-recents-store] Failed to persist recents:')
    )

    vi.useRealTimers()
  })
})
