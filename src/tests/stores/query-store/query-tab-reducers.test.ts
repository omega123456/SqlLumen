import { describe, expect, it } from 'vitest'
import {
  closeQueryExportDialogs,
  evictQueryResultRows,
  patchExportJob,
  patchQueryResult,
  patchQueryResultResidency,
  patchQueryTab,
  putExportJob,
  removeExportJob,
  removeQueryTabs,
  setQueryResultsExpired,
} from '../../../stores/query-store/query-tab-reducers'
import {
  DEFAULT_RESULT_STATE,
  type ResultExportJob,
  type ResultPatch,
  type SingleResultState,
  type TabQueryState,
} from '../../../stores/query-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { resultWith } from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const EVICTED_AT = 1_700_000_000_000
const MISSING_RESULT_INDEX = 5
const THREE_ROW_COUNT = 3
const EDITED_ROW_INDEX = 2

function threeRowResultWith(patch: ResultPatch = {}): SingleResultState {
  return resultWith(patch, resultWith({ view: { slot: { viewRowCount: THREE_ROW_COUNT } } }))
}

function tabWith(results: SingleResultState[]): TabQueryState {
  return { ...makeTabState(), results: results }
}

function stateWith(results: SingleResultState[]) {
  return { tabs: { [TEST_TAB_ID]: tabWith(results) } }
}

function exportJob(overrides: Partial<ResultExportJob> = {}): ResultExportJob {
  return {
    connectionId: TEST_CONNECTION_ID,
    resultIndex: 0,
    format: 'csv',
    filePath: '/tmp/out.csv',
    includeHeaders: true,
    jobId: null,
    queryId: 'q-1',
    status: 'running',
    progress: null,
    cancelRequested: false,
    error: null,
    startToken: 1,
    ...overrides,
  }
}

describe('query tab reducers', () => {
  it('patches an existing tab and seeds a missing one from the fallback', () => {
    const fallbackTab = makeTabState()
    const state = stateWith([threeRowResultWith()])
    const patched = patchQueryTab(state, {
      tabId: TEST_TAB_ID,
      partial: { content: 'SELECT 1' },
      fallbackTab: fallbackTab,
    })
    expect(patched.tabs[TEST_TAB_ID].content).toBe('SELECT 1')
    expect(patched.tabs[TEST_TAB_ID].results).toBe(state.tabs[TEST_TAB_ID].results)
    const seeded = patchQueryTab(
      { tabs: {} },
      { tabId: 'tab-2', partial: { content: 'x' }, fallbackTab: fallbackTab }
    )
    expect(seeded.tabs['tab-2']).toEqual({ ...fallbackTab, content: 'x' })
  })

  it('patches one result and ignores a result index that does not exist', () => {
    const state = stateWith([threeRowResultWith(), threeRowResultWith()])
    const patched = patchQueryResult(state, {
      tabId: TEST_TAB_ID,
      resultIndex: 1,
      partial: { view: { prompts: { isExportOpen: true } } },
    })
    expect(
      patched.tabs[TEST_TAB_ID].results.map((result) => result.view.prompts.isExportOpen)
    ).toEqual([false, true])
    expect(
      patchQueryResult(state, {
        tabId: TEST_TAB_ID,
        resultIndex: MISSING_RESULT_INDEX,
        partial: {},
      })
    ).toBe(state)
    expect(patchQueryResult(state, { tabId: 'missing', resultIndex: 0, partial: {} })).toBe(state)
  })

  it('patches the residency of one result', () => {
    const state = stateWith([threeRowResultWith()])
    const patched = patchQueryResultResidency(state, {
      tabId: TEST_TAB_ID,
      resultIndex: 0,
      partial: { isActive: true },
    })
    expect(patched.tabs[TEST_TAB_ID].results[0].view.residency.rows).toEqual({
      ...DEFAULT_RESULT_STATE.view.residency.rows,
      isActive: true,
    })
  })

  it('evicts the rows of an inactive resident result', () => {
    const inactive = threeRowResultWith({
      view: {
        edit: { rowIndex: EDITED_ROW_INDEX },
        residency: { rows: { status: 'resident', isActive: false, inactiveSince: 1 } },
      },
    })
    const evicted = evictQueryResultRows(stateWith([inactive]), {
      tabId: TEST_TAB_ID,
      resultIndex: 0,
      evictedAt: EVICTED_AT,
    })
    expect(evicted.tabs[TEST_TAB_ID].results[0].view).toMatchObject({
      edit: { rowIndex: null, state: null },
      residency: { evictedAt: EVICTED_AT, rows: { status: 'evicted', isActive: false } },
    })
  })

  it('does not evict an active, expired or missing result', () => {
    const eviction = { tabId: TEST_TAB_ID, resultIndex: 0, evictedAt: EVICTED_AT }
    const active = stateWith([
      threeRowResultWith({
        view: { residency: { rows: { status: 'resident', isActive: true, inactiveSince: null } } },
      }),
    ])
    expect(evictQueryResultRows(active, eviction)).toBe(active)
    const expired = stateWith([threeRowResultWith({ view: { residency: { isExpired: true } } })])
    expect(evictQueryResultRows(expired, eviction)).toBe(expired)
    expect(evictQueryResultRows({ tabs: {} }, eviction)).toEqual({ tabs: {} })
  })

  it('marks results expired and clears the flag again', () => {
    const state = stateWith([
      threeRowResultWith(),
      threeRowResultWith({ view: { residency: { isExpired: true } } }),
    ])
    const expired = setQueryResultsExpired(state, { tabId: TEST_TAB_ID, isExpired: true })
    expect(
      expired.tabs[TEST_TAB_ID].results.map((result) => result.view.residency.isExpired)
    ).toEqual([true, true])
    expect(expired.tabs[TEST_TAB_ID].results[1]).toBe(state.tabs[TEST_TAB_ID].results[1])
    expect(setQueryResultsExpired(expired, { tabId: TEST_TAB_ID, isExpired: true })).toBe(expired)
    const cleared = setQueryResultsExpired(expired, { tabId: TEST_TAB_ID, isExpired: false })
    expect(
      cleared.tabs[TEST_TAB_ID].results.map((result) => result.view.residency.isExpired)
    ).toEqual([false, false])
    expect(setQueryResultsExpired({ tabs: {} }, { tabId: TEST_TAB_ID, isExpired: true })).toEqual({
      tabs: {},
    })
  })

  it('closes every open export dialog of a tab', () => {
    const state = stateWith([
      threeRowResultWith({ view: { prompts: { isExportOpen: true } } }),
      threeRowResultWith(),
    ])
    const closed = closeQueryExportDialogs(state, TEST_TAB_ID)
    expect(
      closed.tabs[TEST_TAB_ID].results.some((result) => result.view.prompts.isExportOpen)
    ).toBe(false)
    expect(closed.tabs[TEST_TAB_ID].results[1]).toBe(state.tabs[TEST_TAB_ID].results[1])
    expect(closeQueryExportDialogs(closed, TEST_TAB_ID)).toBe(closed)
  })

  it('removes several tabs at once', () => {
    const state = { tabs: { a: makeTabState(), b: makeTabState(), c: makeTabState() } }
    expect(Object.keys(removeQueryTabs(state, ['a', 'c']).tabs)).toEqual(['b'])
  })

  it('puts, patches and removes an export job', () => {
    const started = putExportJob({ exportJobs: {} }, { tabId: TEST_TAB_ID, job: exportJob() })
    const patched = patchExportJob(started, { tabId: TEST_TAB_ID, partial: { jobId: 'job-1' } })
    expect(patched.exportJobs[TEST_TAB_ID].jobId).toBe('job-1')
    expect(patchExportJob(started, { tabId: 'missing', partial: { jobId: 'x' } })).toBe(started)
    expect(removeExportJob(patched, TEST_TAB_ID)).toEqual({ exportJobs: {} })
    expect(removeExportJob(patched, 'missing')).toBe(patched)
  })
})
