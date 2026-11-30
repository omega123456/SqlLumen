import { describe, it, expect } from 'vitest'
import { ipc } from '../../ipc-mock'
import { createDeferred } from '../../helpers/assertion-utils'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { flat, firstWindowFor } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  overrideCommands,
  patchResult,
  registerQueryStoreSetup,
} from '../../helpers/query-store-fixtures'
import {
  DEFAULT_QUERY_ROWS,
  DEFAULT_QUERY_TOTAL_ROWS,
  FAST_EXECUTION_TIME_MS,
  FRESH_EXECUTION_TIME_MS,
  FRESH_TOTAL_TIME_MS,
  RAISED_ROW_LIMIT,
  REEXECUTED_TOTAL_ROWS,
  ROW_LIMIT_TOTAL_TIME_MS,
  SORT_PRESERVED_TOTAL_TIME_MS,
  TWO_ID_ROWS,
} from './store.fixtures'
import { registerQueryTab, seedSuccessTab } from './test-helpers'

registerQueryStoreSetup()

describe('useQueryStore — stale query guard', () => {
  it('skips state update if tab was cleaned up during executeQuery', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-stale', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-stale', 'SELECT 1')

    expect(useQueryStore.getState().tabs['tab-stale']?.tabStatus).toBe('running')

    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale')
    expect(useQueryStore.getState().tabs['tab-stale']).toBeUndefined()

    deferredQuery.resolve({
      queryId: 'q-mock',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: 1,
      executionTimeMs: FRESH_EXECUTION_TIME_MS,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),
      autoLimitApplied: false,
    })
    await promise

    expect(useQueryStore.getState().tabs['tab-stale']).toBeUndefined()
  })

  it('skips state update on error if tab was cleaned up during executeQuery', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
    })

    useQueryStore.getState().setContent('tab-stale2', 'SELECT bad')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-stale2', 'SELECT bad')

    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale2')

    deferredQuery.reject(new Error('Query failed'))
    await promise

    expect(useQueryStore.getState().tabs['tab-stale2']).toBeUndefined()
  })
})

describe('useQueryStore — totalTimeMs propagation', () => {
  it('captures totalTimeMs from execute_query on a fresh result', async () => {
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-total',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: DEFAULT_QUERY_TOTAL_ROWS,
        executionTimeMs: FRESH_EXECUTION_TIME_MS,
        totalTimeMs: FRESH_TOTAL_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor(DEFAULT_QUERY_ROWS),
        autoLimitApplied: false,
      }),
      analyze_query_for_edit: () => null,
      evict_results: () => null,
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-total', 'SELECT id FROM t')

    const result = flat('tab-total')
    expect(result.executionTimeMs).toBe(FRESH_EXECUTION_TIME_MS)
    expect(result.totalTimeMs).toBe(FRESH_TOTAL_TIME_MS)
  })

  it('keeps totalTimeMs when clearing a sort (no re-execute)', async () => {
    useQueryStore.getState().setContent('tab-sort-total', 'SELECT 1')
    patchResult('tab-sort-total', {
      view: {
        slot: { queryId: 'q-old' },
        spec: { sort: { column: 'id', direction: 'asc' as const } },
      },
      lastExecutedSql: 'SELECT id FROM t',
      totalTimeMs: SORT_PRESERVED_TOTAL_TIME_MS,
      resultStatus: 'success' as const,
    })
    const clearedSortViewVersion = 2
    ipc.override('set_result_view', () => ({
      viewVersion: clearedSortViewVersion,
      viewRowCount: 0,
      totalRows: 0,
      firstWindow: { offset: 0, rows: [], baseIndices: [] },
    }))

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef('tab-sort-total'), { column: 'id', direction: null })

    expect(flat('tab-sort-total').totalTimeMs).toBe(SORT_PRESERVED_TOTAL_TIME_MS)
    expect(ipc.payloads('execute_query')).toEqual([])
  })

  it('preserves totalTimeMs after changeRowLimit re-executes', async () => {
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-limit-total',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: REEXECUTED_TOTAL_ROWS,
        executionTimeMs: FAST_EXECUTION_TIME_MS,
        totalTimeMs: ROW_LIMIT_TOTAL_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor(TWO_ID_ROWS),
        autoLimitApplied: false,
      }),
      analyze_query_for_edit: () => null,
      evict_results: () => null,
    })

    seedSuccessTab('tab-limit-total', 'SELECT id FROM t', {
      view: { slot: { queryId: 'q-old' } },
    })

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-limit-total', RAISED_ROW_LIMIT)

    expect(flat('tab-limit-total').totalTimeMs).toBe(ROW_LIMIT_TOTAL_TIME_MS)
  })
})

describe('useQueryStore — connection-aware async completion', () => {
  it('marks a completed result active when its connection is globally visible', async () => {
    resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
    registerQueryTab(TEST_CONNECTION_ID, 'tab-visible')

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-visible', 'SELECT id FROM t')

    const residency = flat('tab-visible').view.residency.rows
    expect(residency.isActive).toBe(true)
    expect(residency.inactiveSince).toBeNull()
    expect(flat('tab-visible').rows).toEqual(DEFAULT_QUERY_ROWS)
  })

  it('keeps a completed result resident-but-inactive when the connection is no longer visible', async () => {
    resetWorkspaceStore({ visibleConnectionSessionId: 'conn-other' })
    registerQueryTab(TEST_CONNECTION_ID, 'tab-bg')

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-bg', 'SELECT id FROM t')

    const residency = flat('tab-bg').view.residency.rows
    expect(residency.status).toBe('resident')
    expect(residency.isActive).toBe(false)
    expect(typeof residency.inactiveSince).toBe('number')
    expect(flat('tab-bg').rows).toEqual(DEFAULT_QUERY_ROWS)
  })
})
