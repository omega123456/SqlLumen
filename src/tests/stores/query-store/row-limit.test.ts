import { describe, it, expect, vi } from 'vitest'
import { createDeferred, requireDefined } from '../../helpers/assertion-utils'
import { useQueryStore, DEFAULT_RESULT_STATE } from '../../../stores/query-store'
import {
  ID_INT_COLUMNS,
  flat,
  firstWindowFor,
  makeTabState,
  withRows,
} from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  BOOLEAN_ALIAS_COLUMNS,
  overrideCommands,
  registerQueryStoreSetup,
  resultWith,
} from '../../helpers/query-store-fixtures'
import {
  FAST_EXECUTION_TIME_MS,
  LOWERED_ROW_LIMIT,
  MEDIUM_ROW_LIMIT,
  RAISED_ROW_LIMIT,
  REEXECUTED_TOTAL_ROWS,
  SMALL_ROW_LIMIT,
  TWO_ID_ROWS,
} from './store.fixtures'
import { seedSuccessTab } from './test-helpers'

const PREVIOUS_SELECTED_ROW_INDEX = 3
const SMALL_REEXECUTED_TOTAL_ROWS = 10

registerQueryStoreSetup()

describe('useQueryStore — changeRowLimit', () => {
  it('re-executes query with new page size', async () => {
    const executeFn = vi.fn(() => ({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: REEXECUTED_TOTAL_ROWS,
      executionTimeMs: FAST_EXECUTION_TIME_MS,
      affectedRows: 0,
      firstWindow: firstWindowFor(TWO_ID_ROWS),
      autoLimitApplied: false,
    }))

    overrideCommands({
      execute_query: () => executeFn(),
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab(TEST_TAB_ID, 'SELECT id FROM t', {
      view: { slot: { queryId: 'q-old' }, selection: { rowIndex: PREVIOUS_SELECTED_ROW_INDEX } },
    })

    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    const result = flat(TEST_TAB_ID)
    expect(result.resultStatus).toBe('success')
    expect(result.rowLimit).toBe(RAISED_ROW_LIMIT)
    expect(result.view.slot.queryId).toBe('q-new')
    expect(result.view.slot.totalRows).toBe(REEXECUTED_TOTAL_ROWS)
    expect(result.rows).toEqual(TWO_ID_ROWS)
    expect(result.view.spec.sort).toBeNull()
    expect(result.view.selection.rowIndex).toBeNull()
  })

  it('normalizes tinyint boolean aliases when changeRowLimit re-executes the query', async () => {
    overrideCommands({
      execute_query: () => ({
        queryId: 'q-new-bool',
        columns: BOOLEAN_ALIAS_COLUMNS,
        totalRows: 1,
        executionTimeMs: FAST_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([[false, true, 'resized']]),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-bool-size', 'SELECT is_active FROM t', {
      view: { slot: { queryId: 'q-old' } },
    })

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-bool-size', MEDIUM_ROW_LIMIT)

    const result = flat('tab-bool-size')
    expect(result.rows).toEqual([[0, 1, 'resized']])
    expect(result.rowLimit).toBe(MEDIUM_ROW_LIMIT)
  })

  it('does nothing when no lastExecutedSql', async () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, '')
    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    expect(useQueryStore.getState().getTabState(TEST_TAB_ID).tabStatus).toBe('idle')
  })

  it('sets error status on IPC failure', async () => {
    overrideCommands({
      execute_query: () => {
        throw new Error('Query failed')
      },
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab(TEST_TAB_ID, 'SELECT 1')

    await useQueryStore.getState().changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, RAISED_ROW_LIMIT)
    const result = flat(TEST_TAB_ID)
    expect(result.resultStatus).toBe('error')
    expect(result.errorMessage).toContain('Query failed')
  })

  it('skips state update if tab was cleaned up during changeRowLimit', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-stale-ps', 'SELECT id FROM t')

    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-stale-ps', RAISED_ROW_LIMIT)

    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale-ps')
    expect(useQueryStore.getState().tabs['tab-stale-ps']).toBeUndefined()

    deferredQuery.resolve({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: SMALL_REEXECUTED_TOTAL_ROWS,
      executionTimeMs: FAST_EXECUTION_TIME_MS,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),
      autoLimitApplied: false,
    })
    await promise

    expect(useQueryStore.getState().tabs['tab-stale-ps']).toBeUndefined()
  })

  it('skips error update if tab was cleaned up during failed changeRowLimit', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-stale-ps2', 'SELECT 1')

    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-stale-ps2', SMALL_ROW_LIMIT)

    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-stale-ps2')

    deferredQuery.reject(new Error('Timeout'))
    await promise

    expect(useQueryStore.getState().tabs['tab-stale-ps2']).toBeUndefined()
  })

  it('writes an error result when re-execution fails and the query id is unchanged', async () => {
    overrideCommands({
      execute_query: () => {
        throw new Error('re-exec failed')
      },
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-ps-error-state', 'SELECT 1', {
      view: { slot: { queryId: 'q-stable' } },
    })

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-error-state', MEDIUM_ROW_LIMIT)

    const state = flat('tab-ps-error-state')
    expect(state.resultStatus).toBe('error')
    expect(state.errorMessage).toBe('re-exec failed')
  })

  it('shows warning toast for non-reExecutable results', async () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          content: 'CALL proc()',
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [
            resultWith({
              resultStatus: 'success',
              ...withRows([[1]]),
              reExecutable: false,
              lastExecutedSql: 'CALL proc()',
              view: {
                slot: { queryId: 'q1', columns: ID_INT_COLUMNS, totalRows: 1 },
              },
            }),
          ],
        }),
      },
    })

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, LOWERED_ROW_LIMIT)

    const tab = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tab.results[0].rowLimit).toBe(DEFAULT_RESULT_STATE.rowLimit)
  })
})

describe('useQueryStore — changeRowLimit execution timing', () => {
  it('sets executionStartedAt when entering running state', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-ps-timing', 'SELECT 1')

    const beforeMs = Date.now()
    const promise = useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-timing', RAISED_ROW_LIMIT)

    const runningState = useQueryStore.getState().getTabState('tab-ps-timing')
    expect(runningState.tabStatus).toBe('running')
    const executionStartedAt = requireDefined(runningState.executionStartedAt, 'executionStartedAt')
    expect(executionStartedAt).toBeGreaterThanOrEqual(beforeMs)

    deferredQuery.resolve({
      queryId: 'q-new',
      columns: [{ name: 'id', dataType: 'INT' }],
      totalRows: SMALL_REEXECUTED_TOTAL_ROWS,
      executionTimeMs: FAST_EXECUTION_TIME_MS,
      affectedRows: 0,
      firstWindow: firstWindowFor([[1]]),
      autoLimitApplied: false,
    })
    await promise

    const successState = useQueryStore.getState().getTabState('tab-ps-timing')
    expect(successState.tabStatus).toBe('success')
    expect(successState.executionStartedAt).toBeNull()
  })

  it('clears executionStartedAt on error', async () => {
    overrideCommands({
      execute_query: () => {
        throw new Error('Query failed')
      },
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    seedSuccessTab('tab-ps-err-timing', 'SELECT 1')

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, 'tab-ps-err-timing', RAISED_ROW_LIMIT)

    const state = useQueryStore.getState().getTabState('tab-ps-err-timing')
    expect(state.tabStatus).toBe('error')
    expect(state.executionStartedAt).toBeNull()
  })
})
