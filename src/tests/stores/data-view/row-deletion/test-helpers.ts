import { ipc } from '../../../ipc-mock'
import { useQueryStore, type ResultPatch } from '../../../../stores/query-store'
import { withRows } from '../../../helpers/query-test-utils'
import { patchResult } from '../../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../../helpers/test-constants'
import {
  DELETE_QUERY_ID,
  DELETION_ROWS,
  FIRST_AND_THIRD_RANGES,
  INITIAL_ROW_COUNT,
  NEXT_VIEW_VERSION,
} from './row-deletion.fixtures'

export const USERS_SELECT_SQL = 'SELECT id, name FROM users'

export const EDIT_METADATA = {
  users: {
    database: TEST_DATABASE,
    table: 'users',
    columns: [],
    primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
    foreignKeys: [],
  },
}

export function setupEditableResult(tabId: string, overrides: ResultPatch = {}): void {
  useQueryStore.getState().setContent(tabId, USERS_SELECT_SQL)
  useQueryStore.setState((prev) => ({
    tabs: {
      ...prev.tabs,
      [tabId]: { ...prev.tabs[tabId], connectionId: TEST_CONNECTION_ID },
    },
  }))
  patchResult(tabId, {
    view: {
      slot: {
        columns: [
          { name: 'id', dataType: 'INT' },
          { name: 'name', dataType: 'VARCHAR' },
        ],
        queryId: DELETE_QUERY_ID,
        totalRows: INITIAL_ROW_COUNT,
        viewVersion: 1,
        connectionId: TEST_CONNECTION_ID,
      },
      selection: { rowIndex: 1 },
      editTarget: {
        tableName: 'users',
        tables: EDIT_METADATA,
        boundIndexByName: new Map([
          ['id', 0],
          ['name', 1],
        ]),
      },
      checked: {
        ranges: FIRST_AND_THIRD_RANGES,
        viewVersion: 1,
      },
    },
    ...withRows(DELETION_ROWS),
    latestKnownViewVersion: 1,
    lastExecutedSql: USERS_SELECT_SQL,
  })
  patchResult(tabId, overrides)
}

export function stubRemovedResponse(): void {
  ipc.overridePayload<{ baseIndices: number[] }>('remove_result_rows', (args) => {
    const removed = args.baseIndices.length
    const remainingRows = INITIAL_ROW_COUNT - removed
    return {
      viewVersion: NEXT_VIEW_VERSION,
      viewRowCount: remainingRows,
      totalRows: remainingRows,
    }
  })
}
