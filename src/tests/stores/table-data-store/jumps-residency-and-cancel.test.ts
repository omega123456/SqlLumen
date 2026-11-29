import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ipc, expectToast } from '../../ipc-mock'
import { loadTablePage, tablePageResponse } from '../../helpers/table-data-test-utils'
import { rowsOf } from '../../helpers/query-test-utils'
import { frontendCacheLifecycle } from '../../../lib/frontend-cache-lifecycle'
import { useTableDataStore } from '../../../stores/table-data-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  PAGE,
  REPEAT_JUMP_NONCE,
  RESIDENCY_WINDOW_RESPONSE,
  ROWS,
} from './table-data-store.fixtures'
import {
  TAB_ID,
  INACTIVE_EVICTION_DELAY_MS,
  tab,
  pageRequestNumbers,
  showTableTab,
  deferredPage,
  setUpTableDataStoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpTableDataStoreTest()
})

describe('useTableDataStore — column jumps', () => {
  it('keeps a pre-init request and increments the nonce for repeat jumps', async () => {
    const store = useTableDataStore.getState()

    store.requestColumnJump(TAB_ID, 'name')
    await loadTablePage(TAB_ID, PAGE)
    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]).toEqual({
      columnName: 'name',
      nonce: 1,
    })

    store.requestColumnJump(TAB_ID, 'name')
    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]?.nonce).toBe(REPEAT_JUMP_NONCE)
  })

  it('consumes a request into the highlight and clears it', () => {
    const store = useTableDataStore.getState()
    store.requestColumnJump(TAB_ID, 'name')
    store.consumeColumnJump(TAB_ID)

    expect(useTableDataStore.getState().columnJumpRequests[TAB_ID]).toBeUndefined()
    expect(useTableDataStore.getState().highlightedColumnByTab[TAB_ID]).toBe('name')

    store.clearColumnHighlight(TAB_ID)
    expect(useTableDataStore.getState().highlightedColumnByTab[TAB_ID]).toBeNull()
  })
})

describe('useTableDataStore — row residency', () => {
  it('starts the eviction timer for a page that lands hidden and restores it through a window read', async () => {
    vi.useFakeTimers()
    showTableTab('conn-2')
    await loadTablePage(TAB_ID, PAGE)

    expect(tab().view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: expect.any(Number),
    })
    expect(frontendCacheLifecycle.hasInactiveTimer('table-data:tab-1')).toBe(true)

    await vi.advanceTimersByTimeAsync(INACTIVE_EVICTION_DELAY_MS)
    expect(tab().view.residency.rows.status).toBe('evicted')
    expect(rowsOf(TAB_ID, 0)).toEqual([])
    vi.useRealTimers()

    ipc.override('fetch_result_window', () => RESIDENCY_WINDOW_RESPONSE)
    await useTableDataStore.getState().markTableDataSurfaceActive(TAB_ID)

    expect(tab().view.residency.rows).toMatchObject({ status: 'resident', isActive: true })
    expect(rowsOf(TAB_ID, 0)).toEqual(ROWS)
    expect(pageRequestNumbers()).toEqual([1])
  })
})

describe('useTableDataStore — cancelLoad', () => {
  it('issues cancel_query once and reports the interrupted fetch as a cancellation', async () => {
    await loadTablePage(TAB_ID, PAGE)
    await useTableDataStore.getState().cancelLoad(TAB_ID)
    expect(ipc.payloads('cancel_query')).toEqual([])

    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)
    ipc.override('cancel_query', () => true)
    const fetching = useTableDataStore.getState().refreshData(TAB_ID)

    await useTableDataStore.getState().cancelLoad(TAB_ID)
    await useTableDataStore.getState().cancelLoad(TAB_ID)

    expect(ipc.payloads('cancel_query')).toEqual([
      expect.objectContaining({ connectionId: TEST_CONNECTION_ID, tabId: TAB_ID }),
    ])
    expect(tab().page.isCancelling).toBe(true)
    await expectToast('success', 'Query cancelled')

    page.rejectPage(new Error('Data query failed: query execution was interrupted'))
    await fetching

    expect(tab().page).toMatchObject({
      error: 'Query cancelled by user',
      isLoading: false,
      isCancelling: false,
    })
  })

  it('clears isCancelling when no running query is found and lets the fetch finish', async () => {
    await loadTablePage(TAB_ID, PAGE)
    const page = deferredPage()
    ipc.override('fetch_table_page', () => page.pending)
    ipc.override('cancel_query', () => false)
    const fetching = useTableDataStore.getState().refreshData(TAB_ID)

    await useTableDataStore.getState().cancelLoad(TAB_ID)
    expect(tab().page.isCancelling).toBe(false)

    page.resolvePage(tablePageResponse(PAGE))
    await fetching
    expect(tab().page).toMatchObject({ isLoading: false, error: null })
  })
})
