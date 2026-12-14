import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { requireDefined } from '../../helpers/assertion-utils'
import { resultWith } from '../../helpers/query-store-fixtures'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import {
  designerTabInput,
  objectEditorTabInput,
  schemaInfoTabInput,
  tableDataTabInput,
} from '../../helpers/workspace-tab-fixtures'
import { makeTabState } from '../../helpers/query-test-utils'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { type TabQueryState } from '../../../stores/query-store'
import { resetAssistantStore } from '../../../stores/ai-store/sessions'
import { useSettingsStore } from '../../../stores/settings-store'
import { makeTableDataTabState } from '../../helpers/table-data-test-utils'
import { ipc } from '../../ipc-mock'
import type {
  TableDataTab,
  SchemaInfoTab,
  TableDesignerTab,
  ObjectEditorTab,
  WorkspaceTab,
} from '../../../types/schema'

export function setUpWorkspaceStoreTest(): void {
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
  useTableDataStore.setState({ tabs: {} })
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
  resetAssistantStore()
  resetSettingsStore(settingsWith({ 'results.tableTabsInBottomPanel': 'false' }))
}

export function tabSummaries(tabs: WorkspaceTab[]) {
  return tabs.map((tab) => ({ type: tab.type, label: tab.label }))
}

export function setBottomPanelEnabled(enabled: boolean) {
  useSettingsStore.setState((state) => ({
    ...state,
    settings: {
      ...state.settings,
      'results.tableTabsInBottomPanel': enabled ? 'true' : 'false',
    },
  }))
}

export function makeTab(
  overrides: Partial<Omit<TableDataTab, 'id'>> = {}
): Omit<TableDataTab, 'id'> {
  return tableDataTabInput({ databaseName: 'mydb', ...overrides })
}

export function makeSchemaTab(
  overrides: Partial<Omit<SchemaInfoTab, 'id'>> = {}
): Omit<SchemaInfoTab, 'id'> {
  return schemaInfoTabInput({ databaseName: 'mydb', ...overrides })
}

export function makeDesignerTab(
  overrides: Partial<Omit<TableDesignerTab, 'id'>> = {}
): Omit<TableDesignerTab, 'id'> {
  return designerTabInput({ databaseName: 'mydb', ...overrides })
}

export function makeObjectEditorTab(
  overrides: Partial<Omit<ObjectEditorTab, 'id'>> = {}
): Omit<ObjectEditorTab, 'id'> {
  return objectEditorTabInput({
    label: 'Stored Procedure: my_proc',
    databaseName: 'mydb',
    objectName: 'my_proc',
    objectType: 'procedure',
    ...overrides,
  })
}

export function makeQueryTabState(overrides: Partial<TabQueryState> = {}): TabQueryState {
  return makeTabState({
    content: 'SELECT * FROM users',
    tabStatus: 'success',
    connectionId: TEST_CONNECTION_ID,
    results: [resultWith({ resultStatus: 'success', view: { slot: { queryId: 'q-validate-1' } } })],
    ...overrides,
  })
}

export function evictedTableTabState() {
  return makeTableDataTabState({
    view: {
      slot: { queryId: 'table-page-1', viewRowCount: 1 },
      residency: { rows: { status: 'evicted', isActive: false, inactiveSince: Date.now() } },
    },
  })
}

export function dirtyTableTabState() {
  return makeTableDataTabState({
    view: {
      edit: {
        rowIndex: 0,
        state: {
          rowKey: { id: 1 },
          originalValues: { name: 'Alice' },
          currentValues: { name: 'Bob' },
          modifiedColumns: new Set(['name']),
          isNewRow: false,
        },
      },
    },
  })
}

export function serveRestoredTableRow(row: unknown[]) {
  ipc.override('fetch_result_window', () => ({
    offset: 0,
    rows: [row],
    baseIndices: [0],
    viewRowCount: 1,
    viewVersion: 0,
  }))
}

interface EvictedQueryBehindTableTabParams {
  queryId: string
  inactiveSince: number
  restoredRows: unknown[][]
}

export function seedEvictedQueryBehindTableTab(params: EvictedQueryBehindTableTabParams) {
  useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
  const queryTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
  useQueryStore.setState({
    tabs: {
      [queryTabId]: makeQueryTabState({
        results: [
          resultWith({
            resultStatus: 'success',
            view: {
              slot: {
                connectionId: TEST_CONNECTION_ID,
                queryId: params.queryId,
                viewRowCount: 1,
              },
              residency: {
                rows: {
                  status: 'evicted',
                  isActive: false,
                  inactiveSince: params.inactiveSince,
                },
              },
            },
          }),
        ],
      }),
    },
  })
  ipc.override('touch_results', () => ({ status: 'available' }))
  ipc.override('fetch_result_window', () => ({
    offset: 0,
    rows: params.restoredRows,
    baseIndices: [0],
    viewRowCount: 1,
    viewVersion: 0,
  }))

  useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
  const tableTabId = requireDefined(
    useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'table-data'),
    'table-data tab'
  ).id
  useTableDataStore.setState({
    tabs: {
      [tableTabId]: makeTableDataTabState(),
    },
  })
  return { queryTabId: queryTabId, tableTabId: tableTabId }
}
