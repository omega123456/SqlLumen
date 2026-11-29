import { ALICE_BOB_ROWS, aliceBobExecuteQueryResult } from '../../helpers/query-store-fixtures'

export const JOINED_ORDER_ID = 101
export const UPDATED_USER_ID = 5
export const ORDER_ID_COLUMN_INDEX = 3
export const TWO_COLUMNS_SLICE_END = 2
export const CLONED_ROW_ID = 3
export const BLOB_CLONE_ROW_ID = 2
export const EXPECTED_EXECUTE_REEXECUTION_COUNT = 2
export const SECOND_EXECUTE_CALL = 2
export const LATEST_ROW_ID = 9

export const JOINED_USER_ORDER_ROWS = [[1, 'Alice', 'alice@test.com', 101, '99.95']]

export const ALICE_BOB_WITH_CLONE_ROWS = [...ALICE_BOB_ROWS, [3, 'Alice', 'alice@test.com']]

export const LATEST_ONLY_ROWS = [[9, 'Latest', 'latest@test.com']]

export function cloneRefreshExecuteResult() {
  return aliceBobExecuteQueryResult({
    queryId: 'q-after',
    executionTimeMs: 12,
    rows: ALICE_BOB_WITH_CLONE_ROWS,
  })
}

export function newerQueryExecuteResult() {
  return aliceBobExecuteQueryResult({
    queryId: 'q-newer',
    executionTimeMs: 8,
    rows: LATEST_ONLY_ROWS,
  })
}

export function lateRefreshExecuteResult() {
  return aliceBobExecuteQueryResult({
    queryId: 'q-late-refresh',
    executionTimeMs: 15,
    rows: [...ALICE_BOB_ROWS, [3, 'Cloned', 'alice@test.com']],
  })
}
