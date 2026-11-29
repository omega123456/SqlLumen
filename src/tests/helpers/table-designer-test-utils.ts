import { useTableDesignerStore } from '../../stores/table-designer-store'
import type { TableDesignerTabState } from '../../stores/table-designer-store'
import { EMPTY_USERS_TABLE_SCHEMA } from './table-designer-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from './test-constants'

export function makeDesignerTabState(
  overrides: Partial<TableDesignerTabState> = {}
): TableDesignerTabState {
  return {
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: 'users',
    mode: 'alter',
    originalSchema: null,
    currentSchema: structuredClone(EMPTY_USERS_TABLE_SCHEMA),
    isDirty: false,
    isLoading: false,
    loadError: null,
    ddl: '',
    ddlWarnings: [],
    isDdlLoading: false,
    ddlError: null,
    validationErrors: {},
    pendingNavigationAction: null,
    selectedSubTab: 'columns',
    ...overrides,
  }
}

export function seedDesignerTab(tabState: TableDesignerTabState): void {
  useTableDesignerStore.setState({
    tabs: {
      [TEST_TAB_ID]: tabState,
    },
  })
}
