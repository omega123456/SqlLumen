import { describe, it, expect, beforeEach, vi } from 'vitest'
import { useConnectionStore } from '../../../stores/connection-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { seedVisibleConnection } from '../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../stores/query-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { ipc, expectToast } from '../../ipc-mock'
import { makeTabState } from '../../helpers/query-test-utils'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { tableEditTargetOf } from '../../../stores/table-data-store/table-data-edit-target'
import { TEST_DATABASE } from '../../helpers/test-constants'
import type { WorkspaceTab } from '../../../types/schema'
import {
  setUpConnectionStoreTest,
  mockSavedConnection,
  setUpConnectionSessionsTest,
} from './test-helpers'

const QUERY_EDITOR_WORKSPACE_TAB: WorkspaceTab = {
  id: 'qt-1',
  type: 'query-editor',
  label: 'Query 1',
  connectionId: 'sess-1',
}

const TABLE_DATA_WORKSPACE_TAB: WorkspaceTab = {
  id: 'td-1',
  type: 'table-data',
  label: 'users',
  connectionId: 'sess-1',
  databaseName: TEST_DATABASE,
  objectName: 'users',
  objectType: 'table',
}

function seedSessionWithWorkspaceTab(workspaceTab: WorkspaceTab): void {
  useConnectionStore.setState({
    activeConnections: {
      'sess-1': {
        id: 'sess-1',
        profile: mockSavedConnection,
        status: 'connected',
        serverVersion: '8.0.35',
      },
    },
    activeTabId: 'sess-1',
  })
  seedVisibleConnection('sess-1')
  useWorkspaceStore.setState({
    tabsByConnection: {
      'sess-1': [workspaceTab],
    },
  })
}

function pendingNameEdit(currentName: string) {
  return {
    rowIndex: 0,
    state: {
      rowKey: { id: 1 },
      originalValues: { id: 1, name: 'Alice' },
      currentValues: { id: 1, name: currentName },
      modifiedColumns: new Set(['name']),
      isNewRow: false,
    },
  }
}

beforeEach(() => {
  setUpConnectionStoreTest()
})

describe('connection store sessions', () => {
  beforeEach(() => {
    setUpConnectionSessionsTest()
  })

  // ---------------------------------------------------------------------------
  // closeConnection — aborts when save fails
  // ---------------------------------------------------------------------------

  describe('useConnectionStore — closeConnection aborts on failed save', () => {
    it('does not close connection when query-editor saveCurrentRow fails', async () => {
      const closeConnectionSpy = vi.fn()
      ipc.override('close_connection', () => {
        closeConnectionSpy()
        return null
      })

      seedSessionWithWorkspaceTab(QUERY_EDITOR_WORKSPACE_TAB)

      // Set up query store with pending edits that will fail to save
      useQueryStore.setState({
        tabs: {
          'qt-1': makeTabState({
            view: {
              editTarget: {
                tableName: 'testdb.users',
                tables: {
                  'testdb.users': {
                    database: TEST_DATABASE,
                    table: 'users',
                    columns: [],
                    primaryKey: null, // No PK → save will fail
                    foreignKeys: [],
                  },
                },
              },
              slot: { connectionId: 'sess-1' },
              edit: pendingNameEdit('Changed'),
            },
          }),
        },
      })

      await useConnectionStore.getState().closeConnection('sess-1')

      // Connection should NOT have been closed
      expect(closeConnectionSpy).not.toHaveBeenCalled()
      expect(useConnectionStore.getState().activeConnections['sess-1']).toBeDefined()
      await expectToast('error', 'Connection not closed')
    })

    it('does not close connection when table-data saveCurrentRow fails', async () => {
      const closeConnectionSpy = vi.fn()
      ipc.override('close_connection', () => {
        closeConnectionSpy()
        return null
      })

      seedSessionWithWorkspaceTab(TABLE_DATA_WORKSPACE_TAB)

      ipc.override('update_table_row', () => {
        throw new Error('Lost connection to MySQL server')
      })
      const table = {
        connectionId: 'sess-1',
        database: TEST_DATABASE,
        table: 'users',
        isView: false,
      }
      const meta = {
        columns: [
          makeTableColumnMeta({ name: 'id', dataType: 'INT', isPrimaryKey: true }),
          makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
        ],
        primaryKey: { keyColumns: ['id'], hasAutoIncrement: false, isUniqueKeyFallback: false },
        foreignKeys: [],
      }
      useTableDataStore.setState({
        tabs: {
          'td-1': makeTableDataTabState(
            {
              meta: meta,
              view: {
                editTarget: tableEditTargetOf(table, meta),
                edit: pendingNameEdit('Changed'),
              },
            },
            table
          ),
        },
      })

      await useConnectionStore.getState().closeConnection('sess-1')

      // Connection should NOT have been closed
      expect(closeConnectionSpy).not.toHaveBeenCalled()
      expect(useConnectionStore.getState().activeConnections['sess-1']).toBeDefined()
      await expectToast('error', 'Connection not closed')
    })

    it('proceeds with close when saveCurrentRow succeeds', async () => {
      ipc.override('close_connection', () => null)
      ipc.override('update_table_row', () => null)
      ipc.override('update_result_cell', () => null)
      ipc.override('evict_results', () => null)

      seedSessionWithWorkspaceTab(QUERY_EDITOR_WORKSPACE_TAB)

      // Set up query store with pending edits that will succeed
      useQueryStore.setState({
        tabs: {
          'qt-1': makeTabState({
            view: {
              editTarget: {
                tableName: 'testdb.users',
                tables: {
                  'testdb.users': {
                    database: TEST_DATABASE,
                    table: 'users',
                    columns: [],
                    primaryKey: {
                      keyColumns: ['id'],
                      hasAutoIncrement: true,
                      isUniqueKeyFallback: false,
                    },
                    foreignKeys: [],
                  },
                },
              },
              slot: {
                connectionId: 'sess-1',
                columns: [
                  { name: 'id', dataType: 'INT' },
                  { name: 'name', dataType: 'VARCHAR' },
                ],
              },
              edit: pendingNameEdit('Updated'),
            },
            rows: [[1, 'Alice']],
            rowLimit: 1000,
          }),
        },
      })

      await useConnectionStore.getState().closeConnection('sess-1')

      // Connection should have been closed
      expect(useConnectionStore.getState().activeConnections['sess-1']).toBeUndefined()
    })
  })
})
