import { screen } from '@testing-library/react'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../../stores/object-editor-store'
import type { WorkspaceTabStackGroup } from '../../../../lib/workspace-tab-stacks'
import type { WorkspaceTab } from '../../../../types/schema'
import {
  historyTab,
  processListTab,
  queryTab,
  schemaInfoTab,
  tableTab,
} from '../../../helpers/workspace-tab-fixtures'

function namedTableTab(id: string): WorkspaceTab {
  return tableTab(id, { label: id, databaseName: 'mydb', objectName: id })
}

function namedSchemaTab(id: string): WorkspaceTab {
  return schemaInfoTab(id, { label: id, databaseName: 'mydb', objectName: id })
}

export const QUERIES: WorkspaceTabStackGroup = {
  key: 'queries',
  tabs: [queryTab('q1'), queryTab('q2')],
}
export const TABLES: WorkspaceTabStackGroup = { key: 'tables', tabs: [namedTableTab('t1')] }
export const SCHEMA: WorkspaceTabStackGroup = { key: 'schema', tabs: [namedSchemaTab('s1')] }

export const HISTORY = historyTab('h1')
export const PROCESSLIST = processListTab('p1')

export const item = (key: string) => screen.getByTestId(`workspace-group-rail-item-${key}`)
export const pinned = (type: string) => screen.getByTestId(`workspace-pinned-tab-${type}`)

export function resetGroupRailStores(): void {
  useTableDesignerStore.setState({ tabs: {} })
  useObjectEditorStore.setState({ tabs: {} })
}
