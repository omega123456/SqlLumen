import { FIRST_WINDOW_ROWS } from '../../helpers/shared-ipc-fixtures'

export const WINDOW_RANGES = {
  prefetchVisible: [2100, 2140],
  staleVisible: [2000, 2010],
  tailVisible: [2800, 2810],
  pageSevenVisible: [3600, 3610],
  failedVisible: [2100, 2120],
  pendingVisible: [2100, 2110],
  emptySurfaceVisible: [0, 10],
  offWindowStale: [2000, 2100],
  offWindowAbort: [FIRST_WINDOW_ROWS, 9000],
} satisfies Record<string, [number, number]>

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
