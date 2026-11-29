import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import {
  DEFAULT_TABLE_PROPERTIES,
  USERS_ID_COLUMN,
  USERS_PRIMARY_INDEX,
} from '../../helpers/table-designer-fixtures'

type DesignerSchema = TableDesignerTabState['currentSchema']

const INDEX_EDITOR_COLUMNS: DesignerSchema['columns'] = [
  USERS_ID_COLUMN,
  {
    name: 'email',
    type: 'VARCHAR',
    length: '255',
    nullable: false,
    isPrimaryKey: false,
    isAutoIncrement: false,
    defaultValue: { tag: 'NO_DEFAULT' },
    comment: '',
    originalName: 'email',
  },
  {
    name: 'role_id',
    type: 'INT',
    length: '11',
    nullable: true,
    isPrimaryKey: false,
    isAutoIncrement: false,
    defaultValue: { tag: 'NULL_DEFAULT' },
    comment: '',
    originalName: 'role_id',
  },
]

const EMAIL_UNIQUE_INDEX: DesignerSchema['indexes'][number] = {
  name: 'idx_email',
  indexType: 'UNIQUE',
  columns: ['email'],
}

export const INDEX_EDITOR_ORIGINAL_SCHEMA: DesignerSchema = {
  tableName: 'users',
  columns: INDEX_EDITOR_COLUMNS,
  indexes: [USERS_PRIMARY_INDEX, EMAIL_UNIQUE_INDEX],
  foreignKeys: [],
  properties: DEFAULT_TABLE_PROPERTIES,
}

export const INDEX_EDITOR_CURRENT_SCHEMA: DesignerSchema = {
  ...INDEX_EDITOR_ORIGINAL_SCHEMA,
  indexes: [
    USERS_PRIMARY_INDEX,
    EMAIL_UNIQUE_INDEX,
    { name: 'idx_role_id', indexType: 'INDEX', columns: ['role_id'] },
  ],
}
