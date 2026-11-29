import { beforeEach, describe, expect, it } from 'vitest'
import { ipc, expectToast } from '../ipc-mock'
import { useProcessListStore } from '../../stores/processlist-store'
import { useHistoryStore } from '../../stores/history-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../stores/toast-store'
import type { ProcessRow } from '../../lib/processlist-commands'
import { isIdleProcessRow } from '../../lib/processlist-filter'
import { resetProcessListConnection } from '../../stores/processlist-store/processlist-reducers'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import {
  ACTIVE_AND_IDLE_ROWS,
  EXPECTED_RESET_GENERATIONS,
  FIRST_TWO_IDS,
  INITIAL_GENERATIONS,
  MIXED_KILL_RESULTS,
  POPULATED_CONNECTION_STATE,
  PRESELECTED_STALE_IDS,
  REPLACEMENT_SELECTED_IDS,
  SECOND_CONNECTION_ID,
} from './processlist-store.fixtures'

const CONN = TEST_CONNECTION_ID
const SESSION = 'session-1'
const GET_PROCESSLIST_COMMAND = 'get_processlist'
const SAMPLE_ROW_COUNT = 3
const RESET_ROW_COUNT = 2
const TOGGLE_PROCESS_ID = 5
const CUSTOM_REFRESH_INTERVAL_MS = 10_000
const INITIAL_GENERATION = 3
const INCREMENTED_GENERATION = 4

function makeRows(count: number): ProcessRow[] {
  return Array.from({ length: count }, (_, rowIndex) => ({
    id: rowIndex + 1,
    user: 'root',
    host: 'localhost',
    db: 'mydb',
    command: 'Query',
    time: rowIndex,
    state: 'executing',
    info: `SELECT ${rowIndex}`,
  }))
}

function resetStore() {
  useProcessListStore.setState(useProcessListStore.getInitialState(), true)
  useToastStore.setState({ toasts: [] })
  useHistoryStore.getState().reset()
  _resetToastTimeoutsForTests()
}

beforeEach(() => {
  resetStore()
})

describe('processlist-store', () => {
  describe('fetchProcessList', () => {
    it('fetches rows and updates state', async () => {
      const rows = makeRows(SAMPLE_ROW_COUNT)
      ipc.override(GET_PROCESSLIST_COMMAND, () => rows)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      const state = useProcessListStore.getState()
      expect(state.rowsByConnection[CONN]).toEqual(rows)
      expect(state.isFetchingByConnection[CONN]).toBe(false)
      expect(state.lastRefreshedAtByConnection[CONN]).toBeGreaterThan(0)
      expect(state.fetchErrorByConnection[CONN]).toBeNull()
    })

    it('reconciles selected IDs with new rows', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(PRESELECTED_STALE_IDS) },
      })

      const rows = makeRows(SAMPLE_ROW_COUNT)
      ipc.override(GET_PROCESSLIST_COMMAND, () => rows)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      const selected = useProcessListStore.getState().selectedIdsByConnection[CONN]
      expect(selected).toEqual(new Set(FIRST_TWO_IDS))
    })

    it('removes selected IDs for rows hidden by the exclude-idle filter after refresh', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
        excludeIdleConnectionsByConnection: { [CONN]: true },
      })

      ipc.override(GET_PROCESSLIST_COMMAND, () => ACTIVE_AND_IDLE_ROWS)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(new Set([1]))
    })

    it('preserves all selected IDs when exclude-idle filter is off', async () => {
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
        excludeIdleConnectionsByConnection: { [CONN]: false },
      })

      ipc.override(GET_PROCESSLIST_COMMAND, () => ACTIVE_AND_IDLE_ROWS)

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      expect(useProcessListStore.getState().selectedIdsByConnection[CONN]).toEqual(
        new Set(FIRST_TWO_IDS)
      )
    })

    it('shows error toast on manual fetch failure', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('fail')
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      await expectToast('error', 'Failed to fetch process list')
      expect(useProcessListStore.getState().fetchErrorByConnection[CONN]).toBe('fail')
    })

    it('logs warning on auto-refresh failure and throttles toasts', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('timeout')
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, false)

      const logCalls = ipc.payloads('log_frontend')
      const hasAutoRefreshWarning = logCalls.some(
        (call) =>
          (call as Record<string, unknown>)?.level === 'warn' &&
          String((call as Record<string, unknown>)?.message ?? '').includes('Auto-refresh failed')
      )
      expect(hasAutoRefreshWarning).toBe(true)
      await expectToast('error', 'Process list refresh failed')

      const toastsBefore = [...useToastStore.getState().toasts]
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw new Error('timeout')
      })
      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, false)
      expect(useToastStore.getState().toasts).toEqual(toastsBefore)
    })

    it('normalizes non-Error throw values on manual fetch failure', async () => {
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        throw 'plain-error'
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      await expectToast('error', 'Failed to fetch process list')
      expect(useProcessListStore.getState().fetchErrorByConnection[CONN]).toBe('plain-error')
    })

    it('skips overlapping fetches', async () => {
      let callCount = 0
      ipc.override(GET_PROCESSLIST_COMMAND, () => {
        callCount++
        return makeRows(1)
      })

      useProcessListStore.setState({
        isFetchingByConnection: { [CONN]: true },
      })

      await useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)
      expect(callCount).toBe(0)
    })
  })

  describe('killSelectedProcesses', () => {
    it('calls kill with selected IDs', async () => {
      ipc.overridePayload('kill_queries', (args) => {
        expect((args as { ids: number[] }).ids).toEqual(FIRST_TWO_IDS)
        return MIXED_KILL_RESULTS
      })

      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set(FIRST_TWO_IDS) },
      })

      const killResult = await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)
      expect(killResult).toEqual(MIXED_KILL_RESULTS)
    })

    it('returns empty array when no selection', async () => {
      const killResult = await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)
      expect(killResult).toEqual([])
    })

    it('refreshes loaded query history after killing', async () => {
      ipc.override('kill_queries', () => [{ id: 1, success: true, error: null }])
      useProcessListStore.setState({
        selectedIdsByConnection: { [CONN]: new Set([1]) },
      })
      useHistoryStore.setState({
        entriesByConnection: { [CONN]: [] },
      })

      await useProcessListStore.getState().killSelectedProcesses(CONN, SESSION)

      expect(ipc.payloads('list_history')).toEqual([
        expect.objectContaining({ connectionId: CONN, page: 1 }),
      ])
    })
  })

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
      let resolveIpc: ((rows: ProcessRow[]) => void) | null = null
      ipc.override(
        GET_PROCESSLIST_COMMAND,
        () =>
          new Promise<ProcessRow[]>((resolve) => {
            resolveIpc = resolve
          })
      )

      const fetchPromise = useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)

      useProcessListStore.getState().resetConnection(CONN)

      resolveIpc!(makeRows(SAMPLE_ROW_COUNT))
      await fetchPromise

      expect(useProcessListStore.getState().rowsByConnection[CONN]).toBeUndefined()
    })

    it('discards stale fetch errors after resetConnection', async () => {
      let rejectIpc: ((reason?: unknown) => void) | null = null
      ipc.override(
        GET_PROCESSLIST_COMMAND,
        () =>
          new Promise<ProcessRow[]>((_, reject) => {
            rejectIpc = reject
          })
      )

      const fetchPromise = useProcessListStore.getState().fetchProcessList(CONN, SESSION, true)
      useProcessListStore.getState().resetConnection(CONN)

      rejectIpc!('stale-failure')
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
