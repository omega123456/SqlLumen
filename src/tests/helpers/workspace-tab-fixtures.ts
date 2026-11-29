import type {
  HistoryTab,
  ObjectEditorTab,
  ProcessListTab,
  QueryEditorTab,
  SchemaInfoTab,
  TableDataTab,
  TableDesignerTab,
} from '../../types/schema'
import { useWorkspaceStore } from '../../stores/workspace-store'
import { TEST_CONNECTION_ID } from './test-constants'

export const CONNECTION_ID = TEST_CONNECTION_ID

export function queryTab(
  id: string,
  label = id,
  overrides: Partial<QueryEditorTab> = {}
): QueryEditorTab {
  return {
    id: id,
    type: 'query-editor',
    label: label,
    connectionId: TEST_CONNECTION_ID,
    ...overrides,
  }
}

export function historyTab(id = 'history'): HistoryTab {
  return { id: id, type: 'history', label: 'History', connectionId: TEST_CONNECTION_ID }
}

export function processListTab(id = 'processlist'): ProcessListTab {
  return { id: id, type: 'processlist', label: 'Process list', connectionId: TEST_CONNECTION_ID }
}

export function tableDataTabInput(
  overrides: Partial<Omit<TableDataTab, 'id'>> = {}
): Omit<TableDataTab, 'id'> {
  return {
    type: 'table-data',
    label: 'users',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'shop',
    objectName: 'users',
    objectType: 'table',
    ...overrides,
  }
}

export function tableTab(id: string, overrides: Partial<TableDataTab> = {}): TableDataTab {
  return {
    id: id,
    ...tableDataTabInput(),
    ...overrides,
  }
}

export function schemaInfoTabInput(
  overrides: Partial<Omit<SchemaInfoTab, 'id'>> = {}
): Omit<SchemaInfoTab, 'id'> {
  return {
    type: 'schema-info',
    label: 'users',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'shop',
    objectName: 'users',
    objectType: 'table',
    ...overrides,
  }
}

export function schemaInfoTab(id: string, overrides: Partial<SchemaInfoTab> = {}): SchemaInfoTab {
  return {
    id: id,
    ...schemaInfoTabInput(),
    ...overrides,
  }
}

export function designerTabInput(
  overrides: Partial<Omit<TableDesignerTab, 'id'>> = {}
): Omit<TableDesignerTab, 'id'> {
  return {
    type: 'table-designer',
    label: 'users',
    connectionId: TEST_CONNECTION_ID,
    mode: 'alter',
    databaseName: 'shop',
    objectName: 'users',
    ...overrides,
  }
}

export function designerTab(
  id: string,
  overrides: Partial<TableDesignerTab> = {}
): TableDesignerTab {
  return {
    id: id,
    ...designerTabInput(),
    ...overrides,
  }
}

export function objectEditorTabInput(
  overrides: Partial<Omit<ObjectEditorTab, 'id'>> = {}
): Omit<ObjectEditorTab, 'id'> {
  return {
    type: 'object-editor',
    label: 'View: active_users',
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'shop',
    objectName: 'active_users',
    objectType: 'view',
    mode: 'alter',
    ...overrides,
  }
}

export function objectEditorTab(
  id: string,
  overrides: Partial<ObjectEditorTab> = {}
): ObjectEditorTab {
  return {
    id: id,
    ...objectEditorTabInput(),
    ...overrides,
  }
}

export function openTableDataTab(overrides: Partial<Omit<TableDataTab, 'id'>> = {}): void {
  useWorkspaceStore.getState().openTab(tableDataTabInput(overrides))
}
