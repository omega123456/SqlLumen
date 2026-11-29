import { FIRST_WINDOW_ROWS } from '../helpers/shared-ipc-fixtures'

export const WINDOW_RANGES = {
  prefetchVisible: [2100, 2140] as [number, number],
  staleVisible: [2000, 2010] as [number, number],
  tailVisible: [2800, 2810] as [number, number],
  pageSevenVisible: [3600, 3610] as [number, number],
  failedVisible: [2100, 2120] as [number, number],
  pendingVisible: [2100, 2110] as [number, number],
  emptySurfaceVisible: [0, 10] as [number, number],
  offWindowStale: [2000, 2100] as [number, number],
  offWindowAbort: [FIRST_WINDOW_ROWS, 9000] as [number, number],
}

export const STALE_VIEW_OLD_RESPONSE = {
  offset: 2000,
  rows: [[1]],
  baseIndices: [1],
  viewRowCount: 3000,
  viewVersion: 1,
}

export const UPDATED_VIEW_METADATA = {
  viewVersion: 2,
  viewRowCount: 3000,
}

export const SAVED_ROW_UPDATES = {
  0: 44,
}
