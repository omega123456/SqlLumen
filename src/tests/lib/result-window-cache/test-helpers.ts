import { vi } from 'vitest'
import {
  getLoadedRow,
  getResultSurface,
  seedResultWindow,
  setWindowExpiredHandler,
  setWindowStatusHandler,
} from '../../../lib/result-window-cache'
import type { ColumnMeta } from '../../../types/schema'
import { FIRST_WINDOW_ROWS, MAX_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { ipc } from '../../ipc-mock'

export const TAB_ID = 'tab-w'
export const OTHER_TAB_ID = 'other'
export const UNKNOWN_TAB_ID = 'nope'
export const FETCH_RESULT_WINDOW_COMMAND = 'fetch_result_window'

export const TAB_SURFACE = { route: 'query', tabId: TAB_ID, resultIndex: 0 }
export const COLUMNS: ColumnMeta[] = [{ name: 'id', dataType: 'INT' }]

export function serveWindows(total: number, viewVersion = 1): void {
  ipc.overridePayload(FETCH_RESULT_WINDOW_COMMAND, (args) => {
    const offset = Math.min(Number(args?.offset), total)
    const limit = Math.min(Number(args?.limit), MAX_WINDOW_ROWS)
    const end = Math.min(total, offset + limit)
    const rows = Array.from({ length: end - offset }, (_, rowIndex) => [offset + rowIndex])
    return {
      offset: offset,
      rows: rows,
      baseIndices: rows.map((row) => row[0]),
      viewRowCount: total,
      viewVersion: viewVersion,
    }
  })
}

export function seed(
  total: number,
  firstRows = Math.min(total, FIRST_WINDOW_ROWS),
  viewVersion = 1
): void {
  const rows = Array.from({ length: firstRows }, (_, rowIndex) => [rowIndex])
  seedResultWindow({
    route: 'query',
    connectionId: TEST_CONNECTION_ID,
    tabId: TAB_ID,
    resultIndex: 0,
    queryId: 'q-1',
    viewVersion: viewVersion,
    viewRowCount: total,
    columns: COLUMNS,
    window: { offset: 0, rows: rows, baseIndices: rows.map((_, rowIndex) => rowIndex) },
  })
}

export function loadedPositions(): number[] {
  const total = getResultSurface(TAB_ID, 0)?.viewRowCount ?? 0
  return Array.from({ length: total }, (_, position) => position).filter(
    (position) => getLoadedRow(TAB_ID, 0, position) !== undefined
  )
}

export function windowCalls(): Array<Record<string, unknown>> {
  return ipc.payloads<Record<string, unknown>>(FETCH_RESULT_WINDOW_COMMAND)
}

export function windowCallOffsets(): unknown[] {
  return windowCalls().map((call) => call.offset)
}

export function resetResultWindowTestHandlers(): void {
  vi.useRealTimers()
  setWindowStatusHandler(null)
  setWindowExpiredHandler(null)
}
