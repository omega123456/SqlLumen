import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import {
  DEFAULT_TABLE_PROPERTIES,
  USERS_ID_COLUMN,
  USERS_PRIMARY_INDEX,
} from '../../helpers/table-designer-fixtures'

type DesignerSchema = TableDesignerTabState['currentSchema']

const ROLE_ID_COLUMN: DesignerSchema['columns'][number] = {
  name: 'role_id',
  type: 'INT',
  length: '11',
  nullable: false,
  isPrimaryKey: false,
  isAutoIncrement: false,
  defaultValue: { tag: 'NO_DEFAULT' },
  comment: '',
  originalName: 'role_id',
}

export const FOREIGN_KEY_EDITOR_ORIGINAL_SCHEMA: DesignerSchema = {
  tableName: 'users',
  columns: [USERS_ID_COLUMN, ROLE_ID_COLUMN],
  indexes: [USERS_PRIMARY_INDEX],
  foreignKeys: [],
  properties: DEFAULT_TABLE_PROPERTIES,
}

export const FOREIGN_KEY_EDITOR_CURRENT_SCHEMA: DesignerSchema = {
  ...FOREIGN_KEY_EDITOR_ORIGINAL_SCHEMA,
  foreignKeys: [
    {
      name: 'fk_users_role',
      sourceColumn: 'role_id',
      referencedDatabase: 'app_db',
      referencedTable: 'roles',
      referencedColumn: 'id',
      onDelete: 'CASCADE',
      onUpdate: 'RESTRICT',
      isComposite: false,
    },
    {
      name: 'fk_users_team_membership',
      sourceColumn: 'role_id,team_id',
      referencedDatabase: 'app_db',
      referencedTable: 'teams',
      referencedColumn: 'role_id,team_id',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
      isComposite: true,
    },
  ],
}
