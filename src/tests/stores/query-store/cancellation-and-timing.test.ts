import { describe, it, expect, beforeEach } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { createDeferred, requireDefined } from '../../helpers/assertion-utils'
import { useQueryStore } from '../../../stores/query-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import { flat, firstWindowFor } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { overrideCommands, registerQueryStoreSetup } from '../../helpers/query-store-fixtures'
import { FRESH_EXECUTION_TIME_MS } from './store.fixtures'
import { seedRunningTab } from './test-helpers'

registerQueryStoreSetup()

describe('useQueryStore — executeQuery execution timing', () => {
  it('sets executionStartedAt when entering running state', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    const beforeMs = Date.now()
    useQueryStore.getState().setContent('tab-timing', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-timing', 'SELECT 1')

    const runningState = useQueryStore.getState().getTabState('tab-timing')
    expect(runningState.tabStatus).toBe('running')
    const executionStartedAt = requireDefined(runningState.executionStartedAt, 'executionStartedAt')
    expect(executionStartedAt).toBeGreaterThanOrEqual(beforeMs)
    expect(executionStartedAt).toBeLessThanOrEqual(Date.now())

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

    const successState = useQueryStore.getState().getTabState('tab-timing')
    expect(successState.tabStatus).toBe('success')
    expect(successState.executionStartedAt).toBeNull()
  })

  it('clears executionStartedAt on error', async () => {
    overrideCommands({
      execute_query: () => {
        throw new Error('Query failed')
      },
      evict_results: () => null,
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-err-timing', 'SELECT bad')
    const state = useQueryStore.getState().getTabState('tab-err-timing')
    expect(state.tabStatus).toBe('error')
    expect(state.executionStartedAt).toBeNull()
  })

  it('resets cancel flags at start of executeQuery', async () => {
    useQueryStore.getState().setContent('tab-cancel-reset', 'SELECT 1')
    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancel-reset': {
          ...prev.tabs['tab-cancel-reset'],
          isCancelling: true,
          wasCancelled: true,
          runExport: null,
        },
      },
    }))

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, 'tab-cancel-reset', 'SELECT 1')
    const state = useQueryStore.getState().getTabState('tab-cancel-reset')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)
  })

  it('shows friendly message when query was cancelled', async () => {
    const deferredQuery = createDeferred()
    overrideCommands({
      execute_query: () => deferredQuery.promise,
      evict_results: () => null,
      analyze_query_for_edit: () => null,
    })

    useQueryStore.getState().setContent('tab-cancelled', 'SELECT 1')
    const promise = useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, 'tab-cancelled', 'SELECT SLEEP(100)')

    useQueryStore.setState((prev) => ({
      tabs: {
        ...prev.tabs,
        'tab-cancelled': {
          ...prev.tabs['tab-cancelled'],
          wasCancelled: true,
          runExport: null,
        },
      },
    }))

    deferredQuery.reject(new Error('Query execution was interrupted'))
    await promise

    const state = useQueryStore.getState().getTabState('tab-cancelled')
    expect(state.tabStatus).toBe('error')
    expect(flat('tab-cancelled').errorMessage).toBe('Query cancelled by user')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)
  })
})

describe('useQueryStore — cancelQuery', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] })
    _resetToastTimeoutsForTests()
  })

  it('sets flags correctly and shows success toast when kill was issued', async () => {
    overrideCommands({
      cancel_query: () => true,
      execute_query: () => ({
        queryId: 'q-mock',
        columns: [{ name: 'id', dataType: 'INT' }],
        totalRows: 1,
        executionTimeMs: FRESH_EXECUTION_TIME_MS,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
    })

    seedRunningTab('tab-cancel')

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-cancel')

    const state = useQueryStore.getState().getTabState('tab-cancel')
    expect(state.isCancelling).toBe(true)
    expect(state.wasCancelled).toBe(true)

    await expectToast('success', 'Query cancelled')
  })

  it('resets flags on no-op (query already finished) with no toast', async () => {
    overrideCommands({
      cancel_query: () => false,
      evict_results: () => null,
    })

    seedRunningTab('tab-noop')

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-noop')

    const state = useQueryStore.getState().getTabState('tab-noop')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)

    const toasts = useToastStore.getState().toasts
    expect(toasts).toEqual([])
  })

  it('resets flags and shows error toast on IPC error', async () => {
    overrideCommands({
      cancel_query: () => {
        throw new Error('Connection lost')
      },
      evict_results: () => null,
    })

    seedRunningTab('tab-cancel-err')

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-cancel-err')

    const state = useQueryStore.getState().getTabState('tab-cancel-err')
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)

    await expectToast('error', 'Cancel failed')
  })

  it('prevents double-cancel when isCancelling is already true', async () => {
    let cancelCallCount = 0
    overrideCommands({
      cancel_query: () => {
        cancelCallCount++
        return true
      },
      evict_results: () => null,
    })

    seedRunningTab('tab-dbl', { isCancelling: true })

    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-dbl')

    expect(cancelCallCount).toBe(0)
  })

  it('does nothing when the tab does not exist', async () => {
    await useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'nonexistent')

    expect(ipc.payloads('cancel_query')).toEqual([])
  })

  it('does not create ghost tab state if tab was closed during cancel IPC', async () => {
    const deferredCancel = createDeferred<boolean>()
    overrideCommands({
      cancel_query: () => deferredCancel.promise,
      evict_results: () => null,
    })

    seedRunningTab('tab-ghost')

    const promise = useQueryStore.getState().cancelQuery(TEST_CONNECTION_ID, 'tab-ghost')

    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, 'tab-ghost')
    expect(useQueryStore.getState().tabs['tab-ghost']).toBeUndefined()

    deferredCancel.resolve(true)
    await promise

    expect(useQueryStore.getState().tabs['tab-ghost']).toBeUndefined()
  })
})
