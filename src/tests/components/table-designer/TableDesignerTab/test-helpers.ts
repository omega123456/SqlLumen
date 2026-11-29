import { useSchemaStore } from '../../../../stores/schema-store'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { useThemeStore } from '../../../../stores/theme-store'
import { resetWorkspaceStore } from '../../../helpers/workspace-test-utils'
import { designerTab } from '../../../helpers/workspace-tab-fixtures'
import { ipc } from '../../../ipc-mock'
import type {
  TableDesignerColumnDef,
  TableDesignerTab as TableDesignerTabType,
} from '../../../../types/schema'
import { TEST_TAB_ID } from '../../../helpers/test-constants'

export function makeColumn(name: string): TableDesignerColumnDef {
  return {
    name: name,
    type: 'INT',
    length: '',
    nullable: false,
    isPrimaryKey: false,
    isAutoIncrement: false,
    defaultValue: { tag: 'NO_DEFAULT' },
    comment: '',
    originalName: name,
  }
}

export function makeTab(overrides: Partial<TableDesignerTabType> = {}): TableDesignerTabType {
  return designerTab(TEST_TAB_ID, { databaseName: 'app_db', ...overrides })
}

export function setUpTableDesignerTabTest(): void {
  useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
  useTableDesignerStore.setState({ tabs: {} })
  resetWorkspaceStore()
  useSchemaStore.setState({ connectionStates: {} })
  useThemeStore.setState({ theme: 'dark', resolvedTheme: 'dark' })
  ipc.override('load_table_for_designer', () => ({
    tableName: 'users',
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
  }))
  ipc.override('generate_table_ddl', () => ({ ddl: 'ALTER TABLE `users` ...', warnings: [] }))
  ipc.override('apply_table_ddl', () => undefined)
  ipc.override('list_schema_objects', () => ['roles', 'teams'])
  ipc.override('list_columns', () => [])
  ipc.override('list_charsets', () => [
    {
      charset: 'utf8mb4',
      description: 'UTF-8 Unicode',
      defaultCollation: 'utf8mb4_unicode_ci',
      maxLength: 4,
    },
  ])
  ipc.override('list_collations', () => [
    { name: 'utf8mb4_unicode_ci', charset: 'utf8mb4', isDefault: true },
  ])
}
