import { resultWith } from '../../../helpers/query-store-fixtures'
import { makeTabState } from '../../../helpers/query-test-utils'
import { makeTableDataTabState } from '../../../helpers/table-data-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { designerTab, objectEditorTab, tableTab } from '../../../helpers/workspace-tab-fixtures'
import type { ObjectEditorTabState } from '../../../../stores/object-editor-store'
import type { TableDesignerTabState } from '../../../../stores/table-designer-store'

export const INSTALLING_UPDATE_FIXTURE = {
  status: 'installing' as const,
  availableVersion: '2.0.0',
  downloadProgress: 42,
}

export const TWO_ACTIVE_CONNECTIONS = 2

export function buildActiveWorkQueryTabs() {
  return {
    'query-1': makeTabState({
      tabStatus: 'running',
      connectionId: TEST_CONNECTION_ID,
      results: [
        resultWith({
          resultStatus: 'running',
          rowLimit: 100,
          lastExecutedSql: 'select 1',
          view: { slot: { queryId: 'q1' } },
        }),
      ],
    }),
    'query-2': makeTabState({
      tabStatus: 'success',
      connectionId: TEST_CONNECTION_ID,
      results: [
        resultWith({
          resultStatus: 'success',
          rowLimit: 100,
          lastExecutedSql: 'select 2',
          view: {
            slot: { connectionId: TEST_CONNECTION_ID, totalRows: 1, queryId: 'q2' },
            edit: {
              state: {
                rowKey: { id: 1 },
                originalValues: { id: 1, name: 'Alice' },
                currentValues: { id: 1, name: 'Alicia' },
                modifiedColumns: new Set(['name']),
                isNewRow: false,
              },
              rowIndex: 0,
            },
            editTarget: { tableName: 'users', tables: {}, foreignKeys: [] },
          },
        }),
      ],
    }),
  }
}

export function buildActiveWorkWorkspaceTabs() {
  return [
    tableTab('table-tab', { label: 'users', databaseName: 'db', objectName: 'users' }),
    designerTab('designer-tab', {
      label: 'orders',
      databaseName: 'db',
      objectName: 'orders',
    }),
    objectEditorTab('object-tab', {
      label: 'View: v_users',
      databaseName: 'db',
      objectName: 'v_users',
    }),
  ]
}

export function buildDirtyTableDataTab() {
  return makeTableDataTabState(
    {
      view: {
        edit: {
          rowIndex: 0,
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1 },
            currentValues: { id: 1, name: 'Changed' },
            modifiedColumns: new Set(['name']),
            isNewRow: false,
          },
        },
      },
    },
    { connectionId: TEST_CONNECTION_ID, database: 'db', table: 'users', isView: false }
  )
}

export function buildDirtyDesignerTab(): TableDesignerTabState {
  return {
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'db',
    objectName: 'orders',
    mode: 'alter',
    originalSchema: null,
    currentSchema: {
      tableName: 'orders',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: null,
        rowFormat: 'DEFAULT',
        comment: '',
      },
    },
    isDirty: true,
    isLoading: false,
    loadError: null,
    ddl: '',
    ddlWarnings: [],
    isDdlLoading: false,
    ddlError: null,
    validationErrors: {},
    pendingNavigationAction: null,
    selectedSubTab: 'columns',
  }
}

export function buildDirtyObjectEditorTab(): ObjectEditorTabState {
  return {
    connectionId: TEST_CONNECTION_ID,
    database: 'db',
    objectName: 'v_users',
    objectType: 'view',
    mode: 'alter',
    content: 'changed',
    originalContent: 'original',
    isLoading: false,
    isSaving: false,
    error: null,
    pendingNavigationAction: null,
    savedObjectName: null,
  }
}
