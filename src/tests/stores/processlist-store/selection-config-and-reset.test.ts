import { beforeEach, describe, expect, it } from 'vitest'
import { ipc } from '../../ipc-mock'
import { createDeferred } from '../../helpers/assertion-utils'
import { useProcessListStore } from '../../../stores/processlist-store'
import { useToastStore } from '../../../stores/toast-store'
import type { ProcessRow } from '../../../lib/processlist-commands'
import { isIdleProcessRow } from '../../../lib/processlist-filter'
import { resetProcessListConnection } from '../../../stores/processlist-store/processlist-reducers'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  ACTIVE_AND_IDLE_ROWS,
  EXPECTED_RESET_GENERATIONS,
  FIRST_TWO_IDS,
  INITIAL_GENERATIONS,
  POPULATED_CONNECTION_STATE,
  REPLACEMENT_SELECTED_IDS,
  SECOND_CONNECTION_ID,
} from './processlist-store.fixtures'
import {
  CONN,
  SESSION,
  GET_PROCESSLIST_COMMAND,
  SAMPLE_ROW_COUNT,
  RESET_ROW_COUNT,
  TOGGLE_PROCESS_ID,
  CUSTOM_REFRESH_INTERVAL_MS,
  INITIAL_GENERATION,
  INCREMENTED_GENERATION,
  makeRows,
  resetStore,
} from './test-helpers'

beforeEach(() => {
  resetStore()
})

describe('processlist-store', () => {
  describe('selection actions', () => {
    it('setSelectedIds replaces selection', () => {
      useProcessListStore.getState().setSelectedIds(CONN, new Set(REPLACEMENT_SELECTED_IDS))
      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(
        new Set(REPLACEMENT_SELECTED_IDS)
      )
    })

    it('toggleSelectedId adds and removes', () => {
      useProcessListStore.getState().toggleSelectedId(CONN, TOGGLE_PROCESS_ID)
      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(
        new Set([TOGGLE_PROCESS_ID])
      )

      useProcessListStore.getState().toggleSelectedId(CONN, TOGGLE_PROCESS_ID)
      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(new Set())
    })
  })

  describe('config actions', () => {
    it('setRefreshInterval updates interval', () => {
      useProcessListStore.getState().setRefreshInterval(CONN, CUSTOM_REFRESH_INTERVAL_MS)
      expect(useProcessListStore.getState().refreshIntervalMsByConnection[CONN]).toBe(
        CUSTOM_REFRESH_INTERVAL_MS
      )
    })

    it('setExcludeIdleConnections removes idle selections when enabling exclude-idle filter', () => {
      expect(isIdleProcessRow(ACTIVE_AND_IDLE_ROWS[1])).toBe(true)

      useProcessListStore.setState({
        rowsByConnection: { [CONN]: ACTIVE_AND_IDLE_ROWS },
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
      })

      useProcessListStore.getState().setExcludeIdleConnections(CONN, true)

      const state = useProcessListStore.getState()
      expect(state.excludeIdleConnectionsByConnection[CONN]).toBe(true)
      expect(state.selectedIdsByConnection[CONN]).toEqual(new Set([1]))
    })

    it('setExcludeIdleConnections preserves all selections when disabling exclude-idle filter', () => {
      useProcessListStore.setState({
        rowsByConnection: { [CONN]: ACTIVE_AND_IDLE_ROWS },
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
      })

      useProcessListStore.getState().setExcludeIdleConnections(CONN, false)

      const state = useProcessListStore.getState()
      expect(state.excludeIdleConnectionsByConnection[CONN]).toBe(false)
      expect(state.selectedIdsByConnection[CONN]).toEqual(new Set(FIRST_TWO_IDS))
    })

    it('setExcludeIdleConnections can show idle rows again', () => {
      useProcessListStore.getState().setExcludeIdleConnections(CONN, false)
      expect(useProcessListStore.getState().excludeIdleConnectionsByConnection[CONN]).toBe(false)
    })

    it('setConfirmDialogOpen updates state', () => {
      useProcessListStore.getState().setConfirmDialogOpen(CONN, true)
      expect(useProcessListStore.getState().isConfirmDialogOpenByConnection[CONN]).toBe(true)
    })

    it('setSortColumn updates sort', () => {
      useProcessListStore.getState().setSortColumn(CONN, { columnKey: 'time', direction: 'DESC' })
      expect(useProcessListStore.getState().sortColumnByConnection[CONN]).toEqual({
        columnKey: 'time',
        direction: 'DESC',
      })

      useProcessListStore.getState().setSortColumn(CONN, null)
      expect(useProcessListStore.getState().sortColumnByConnection[CONN]).toBeNull()
    })
  })

  describe('resetConnection', () => {
    it('clears all state for a connection', () => {
      useProcessListStore.setState({
        rowsByConnection: { [CONN]: makeRows(RESET_ROW_COUNT) },
        selectedIdsByConnection: { [CONN]: new Set([1]) },
        refreshIntervalMsByConnection: { [CONN]: POPULATED_CONNECTION_STATE.refreshIntervalMs },
        excludeIdleConnectionsByConnection: { [CONN]: false },
        isConfirmDialogOpenByConnection: { [CONN]: true },
        isSummaryDialogOpenByConnection: { [CONN]: true },
        sortColumnByConnection: { [CONN]: { columnKey: 'id', direction: 'ASC' } },
        lastErrorToastAtByConnection: { [CONN]: POPULATED_CONNECTION_STATE.lastErrorToastAt },
        fetchErrorByConnection: { [CONN]: 'err' },
        isFetchingByConnection: { [CONN]: true },
        lastRefreshedAtByConnection: { [CONN]: POPULATED_CONNECTION_STATE.lastRefreshedAt },
        fetchGenerationByConnection: { [CONN]: POPULATED_CONNECTION_STATE.fetchGeneration },
      })

      useProcessListStore.getState().resetConnection(CONN)

      const state = useProcessListStore.getState()
      expect(state.rowsByConnection[CONN]).toBeUndefined()
      expect(state.selectedIdsByConnection[CONN]).toBeUndefined()
      expect(state.refreshIntervalMsByConnection[CONN]).toBeUndefined()
      expect(state.excludeIdleConnectionsByConnection[CONN]).toBeUndefined()
      expect(state.isFetchingByConnection[CONN]).toBeUndefined()
      expect(state.isSummaryDialogOpenByConnection[CONN]).toBeUndefined()
    })

    it('increments generation to invalidate in-flight fetches', () => {
      useProcessListStore.setState({
        fetchGenerationByConnection: { [CONN]: INITIAL_GENERATION },
      })

      useProcessListStore.getState().resetConnection(CONN)

      expect(useProcessListStore.getState().fetchGenerationByConnection[CONN]).toBe(
        INCREMENTED_GENERATION
      )
    })
  })

  describe('setSummaryDialogOpen', () => {
    it('updates summary dialog state', () => {
      useProcessListStore.getState().setSummaryDialogOpen(CONN, true)
      expect(useProcessListStore.getState().isSummaryDialogOpenByConnection[CONN]).toBe(true)

      useProcessListStore.getState().setSummaryDialogOpen(CONN, false)
      expect(useProcessListStore.getState().isSummaryDialogOpenByConnection[CONN]).toBe(false)
    })
  })

  describe('generation guard', () => {
    it('discards stale fetch results after resetConnection', async () => {
      const deferred = createDeferred<ProcessRow[]>()
      ipc.override(GET_PROCESSLIST_COMMAND, () => deferred.promise)

      const fetchPromise = useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      useProcessListStore.getState().resetConnection(CONN)

      deferred.resolve(makeRows(SAMPLE_ROW_COUNT))
      await fetchPromise

      expect(useProcessListStore.getState().rowsByConnection[CONN]).toBeUndefined()
    })

    it('discards stale fetch errors after resetConnection', async () => {
      const deferred = createDeferred<ProcessRow[]>()
      ipc.override(GET_PROCESSLIST_COMMAND, () => deferred.promise)

      const fetchPromise = useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)
      useProcessListStore.getState().resetConnection(CONN)

      deferred.reject('stale-failure')
      await fetchPromise

      expect(useProcessListStore.getState().fetchErrorByConnection[CONN]).toBeUndefined()
      expect(useToastStore.getState().toasts.some((toast) => toast.variant === 'error')).toBe(false)
    })
  })
})

describe('processlist reducers', () => {
  const REFRESH_INTERVAL_MS = 2_000
  const REFRESHED_AT = 1_700_000_000_000

  function connectionRecord<TValue>(value: TValue): Record<string, TValue> {
    return { [TEST_CONNECTION_ID]: value, [SECOND_CONNECTION_ID]: value }
  }

  describe('process list reducers', () => {
    it('forgets one connection and bumps its fetch generation', () => {
      const state = {
        rowsByConnection: connectionRecord([]),
        lastRefreshedAtByConnection: connectionRecord<number | null>(REFRESHED_AT),
        selectedIdsByConnection: connectionRecord(new Set<number>()),
        refreshIntervalMsByConnection: connectionRecord(REFRESH_INTERVAL_MS),
        excludeIdleConnectionsByConnection: connectionRecord(true),
        isConfirmDialogOpenByConnection: connectionRecord(false),
        isSummaryDialogOpenByConnection: connectionRecord(false),
        sortColumnByConnection: connectionRecord(null),
        lastErrorToastAtByConnection: connectionRecord<number | null>(null),
        fetchErrorByConnection: connectionRecord<string | null>(null),
        isFetchingByConnection: connectionRecord(false),
        hasFetchedByConnection: connectionRecord(true),
        fetchGenerationByConnection: INITIAL_GENERATIONS,
      }
      const reset = resetProcessListConnection(state, TEST_CONNECTION_ID)
      expect(Object.keys(reset.rowsByConnection)).toEqual([SECOND_CONNECTION_ID])
      expect(Object.keys(reset.hasFetchedByConnection)).toEqual([SECOND_CONNECTION_ID])
      expect(reset.fetchGenerationByConnection).toEqual(EXPECTED_RESET_GENERATIONS)
    })
  })
})
