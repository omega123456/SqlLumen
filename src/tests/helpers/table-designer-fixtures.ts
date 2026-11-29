import type { TableDesignerTabState } from '../../stores/table-designer-store'

type DesignerSchema = TableDesignerTabState['currentSchema']
type DesignerColumn = DesignerSchema['columns'][number]

export const DEFAULT_TABLE_PROPERTIES: DesignerSchema['properties'] = {
  engine: 'InnoDB',
  charset: 'utf8mb4',
  collation: 'utf8mb4_unicode_ci',
  autoIncrement: null,
  rowFormat: 'DEFAULT',
  comment: '',
}

export const EMPTY_USERS_TABLE_SCHEMA: DesignerSchema = {
  tableName: 'users',
  columns: [],
  indexes: [],
  foreignKeys: [],
  properties: DEFAULT_TABLE_PROPERTIES,
}

export const USERS_ID_COLUMN: DesignerColumn = {
  name: 'id',
  type: 'INT',
  length: '11',
  nullable: false,
  isPrimaryKey: true,
  isAutoIncrement: true,
  defaultValue: { tag: 'NO_DEFAULT' },
  comment: '',
  originalName: 'id',
}

export const USERS_PRIMARY_INDEX: DesignerSchema['indexes'][number] = {
  name: 'PRIMARY',
  indexType: 'PRIMARY',
  columns: ['id'],
}
