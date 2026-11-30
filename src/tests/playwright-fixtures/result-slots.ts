import {
  createReexecuteResultFixture,
  createTruncatedCallQueryResults,
  DEFAULT_CALL_QUERY_RESULTS,
  DEFAULT_MULTI_QUERY_RESULTS,
  DEFAULT_ROW_CEILING,
  FIRST_WINDOW_ROWS,
} from './query-results'
import { buildResultView, sliceResultWindow, toWindowedQueryResult } from './result-view'
import type {
  AppendResultRowFixtureArgs,
  ExecuteQueryFixtureArgs,
  FetchResultWindowFixtureArgs,
  FetchResultWindowFixtureResult,
  FetchTablePageFixtureArgs,
  ReexecuteFixtureArgs,
  RemoveResultRowsFixtureArgs,
  RemoveResultRowsFixtureResult,
  ResultSlotArgs,
  ResultWindowRequest,
  SetResultViewFixtureArgs,
  SetResultViewFixtureResult,
} from './registry-state'
import { getQueryResultFixture, getTableDataFixture } from './schema-and-table-getters'
import type {
  PlaywrightQueryResult,
  PlaywrightQueryResultFixture,
  PlaywrightTableDataResult,
  PlaywrightViewSpec,
} from './types'

interface ResultSlotState {
  fixture: PlaywrightQueryResultFixture
  viewVersion: number
  view: number[]
  tombstones: Set<number>
  spec: PlaywrightViewSpec | null
}

interface StoreResultParams {
  tabId: string
  resultIndex: number
  fixture: PlaywrightQueryResultFixture
  spec: PlaywrightViewSpec | null
}

const TABLE_PAGE_RESULT_INDEX = 0

const resultSlots = new Map<string, ResultSlotState>()
let resultWindowRequests: ResultWindowRequest[] = []
let tablePageFetchCount = 0

function slotKey(tabId: string, resultIndex: number): string {
  return `${tabId}:${resultIndex}`
}

function liveRowCount(state: ResultSlotState): number {
  return state.fixture.rows.length - state.tombstones.size
}

function storeResult(params: StoreResultParams): PlaywrightQueryResult {
  const { tabId, resultIndex, fixture, spec } = params
  const state: ResultSlotState = {
    fixture: fixture,
    viewVersion: 1,
    view: buildResultView(fixture, spec),
    tombstones: new Set(),
    spec: spec,
  }
  resultSlots.set(slotKey(tabId, resultIndex), state)
  return toWindowedQueryResult({
    fixture: fixture,
    view: state.view,
    viewVersion: state.viewVersion,
    liveRows: liveRowCount(state),
  })
}

function requireSlot({ tabId, resultIndex, queryId }: ResultSlotArgs): ResultSlotState {
  const state = resultSlots.get(slotKey(tabId, resultIndex))
  if (!state) {
    throw new Error('results_expired: Results expired. Re-run the query.')
  }
  const isSameQuery = state.fixture.queryId === queryId
  if (!isSameQuery) {
    throw new Error('Results were refreshed. Re-run the query to see the latest rows.')
  }
  return state
}

function deleteTabSlots(tabId: string): void {
  for (const key of [...resultSlots.keys()]) {
    if (key.startsWith(`${tabId}:`)) resultSlots.delete(key)
  }
}

function storeAll(tabId: string, fixtures: PlaywrightQueryResultFixture[]) {
  deleteTabSlots(tabId)
  return {
    results: fixtures.map((fixture, index) =>
      storeResult({ tabId: tabId, resultIndex: index, fixture: fixture, spec: null })
    ),
  }
}

export function executeQueryFixture(args: ExecuteQueryFixtureArgs): PlaywrightQueryResult {
  const fixture = getQueryResultFixture(args.sql, args.activeMockDb)
  deleteTabSlots(args.tabId)
  return storeResult({
    tabId: args.tabId,
    resultIndex: 0,
    fixture: fixture,
    spec: args.viewSpec ?? null,
  })
}

export function executeMultiQueryFixture(args: { tabId: string }) {
  return storeAll(args.tabId, DEFAULT_MULTI_QUERY_RESULTS)
}

export function executeCallQueryFixture(args: { tabId: string; sql: string }) {
  return storeAll(
    args.tabId,
    /truncated_call/i.test(args.sql)
      ? createTruncatedCallQueryResults()
      : DEFAULT_CALL_QUERY_RESULTS
  )
}

export function reexecuteSingleResultFixture(args: ReexecuteFixtureArgs): PlaywrightQueryResult {
  return storeResult({
    tabId: args.tabId,
    resultIndex: args.resultIndex,
    fixture: createReexecuteResultFixture(args.sql),
    spec: args.viewSpec ?? null,
  })
}

function hasColumn(fixture: PlaywrightQueryResultFixture, columnName: string): boolean {
  return fixture.columns.some((column) => column.name === columnName)
}

function assertKnownSortColumn(
  fixture: PlaywrightQueryResultFixture,
  sortColumn: string | undefined
): void {
  if (!sortColumn) return
  if (hasColumn(fixture, sortColumn)) return
  throw new Error(`Column '${sortColumn}' not found in result`)
}

export function setResultViewFixture(args: SetResultViewFixtureArgs): SetResultViewFixtureResult {
  const state = requireSlot(args)
  if (args.baseViewVersion !== state.viewVersion) {
    throw new Error(`view_superseded: current=${state.viewVersion}`)
  }
  assertKnownSortColumn(state.fixture, args.viewSpec.sort?.column)
  state.spec = args.viewSpec
  state.view = buildResultView(state.fixture, args.viewSpec, state.tombstones)
  state.viewVersion += 1
  return {
    viewVersion: state.viewVersion,
    viewRowCount: state.view.length,
    totalRows: liveRowCount(state),
    firstWindow: sliceResultWindow({
      fixture: state.fixture,
      view: state.view,
      offset: 0,
      limit: FIRST_WINDOW_ROWS,
    }),
  }
}

export function fetchResultWindowFixture(
  args: FetchResultWindowFixtureArgs
): FetchResultWindowFixtureResult {
  const state = requireSlot(args)
  if (args.viewVersion !== state.viewVersion) {
    throw new Error(`view_stale: requested ${args.viewVersion}, current ${state.viewVersion}`)
  }
  resultWindowRequests.push({
    tabId: args.tabId,
    resultIndex: args.resultIndex,
    offset: args.offset,
    limit: args.limit,
  })
  return {
    ...sliceResultWindow({
      fixture: state.fixture,
      view: state.view,
      offset: args.offset,
      limit: args.limit,
    }),
    viewRowCount: state.view.length,
    viewVersion: state.viewVersion,
  }
}

export function removeResultRowsFixture(
  args: RemoveResultRowsFixtureArgs
): RemoveResultRowsFixtureResult {
  const state = requireSlot(args)
  if (args.baseViewVersion !== state.viewVersion) {
    throw new Error(`view_superseded: current=${state.viewVersion}`)
  }
  args.baseIndices.forEach((base) => state.tombstones.add(base))
  state.view = buildResultView(state.fixture, state.spec, state.tombstones)
  state.viewVersion += 1
  return {
    viewVersion: state.viewVersion,
    viewRowCount: state.view.length,
    totalRows: liveRowCount(state),
  }
}

function tablePageFixture(table: PlaywrightTableDataResult): PlaywrightQueryResultFixture {
  tablePageFetchCount += 1
  return {
    queryId: `table-page-${tablePageFetchCount}`,
    columns: table.columns,
    executionTimeMs: table.executionTimeMs,
    totalTimeMs: table.executionTimeMs,
    affectedRows: 0,
    rows: table.rows.slice(),
    autoLimitApplied: false,
  }
}

export function fetchTablePageFixture(args: FetchTablePageFixtureArgs) {
  const table = getTableDataFixture(args.table)
  const fixture = tablePageFixture(table)
  const stored = storeResult({
    tabId: args.tabId,
    resultIndex: TABLE_PAGE_RESULT_INDEX,
    fixture: fixture,
    spec: null,
  })
  return {
    queryId: fixture.queryId,
    columns: table.columns,
    primaryKey: table.primaryKey,
    currentPage: args.page,
    pageSize: table.pageSize,
    executionTimeMs: table.executionTimeMs,
    viewRowCount: stored.viewRowCount,
    viewVersion: stored.viewVersion,
    totalRows: stored.totalRows,
    rowCeiling: DEFAULT_ROW_CEILING,
    firstWindow: stored.firstWindow,
  }
}

export function appendResultRowFixture(args: AppendResultRowFixtureArgs) {
  const state = requireSlot(args)
  if (args.baseViewVersion !== state.viewVersion) {
    throw new Error(`view_superseded: current=${state.viewVersion}`)
  }
  const baseIndex = state.fixture.rows.length
  state.fixture.rows.push(args.row)
  state.view.push(baseIndex)
  state.viewVersion += 1
  const lastViewIndex = state.view.length - 1
  return {
    baseIndex: baseIndex,
    viewVersion: state.viewVersion,
    viewRowCount: state.view.length,
    totalRows: liveRowCount(state),
    window: sliceResultWindow({
      fixture: state.fixture,
      view: state.view,
      offset: lastViewIndex,
      limit: 1,
    }),
  }
}

export function getResultWindowRequests(): ResultWindowRequest[] {
  return resultWindowRequests.slice()
}

export function resetResultSlots(): void {
  resultSlots.clear()
  tablePageFetchCount = 0
  resultWindowRequests = []
}
