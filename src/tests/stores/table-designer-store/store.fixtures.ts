import type { TableDesignerSchema } from '../../../types/schema'

export const DEFAULT_TABLE_PROPERTIES = {
  engine: 'InnoDB',
  charset: 'utf8mb4',
  collation: 'utf8mb4_unicode_ci',
  autoIncrement: null,
  rowFormat: 'DEFAULT',
  comment: '',
}

export const LOADED_USERS_SCHEMA: TableDesignerSchema = {
  tableName: 'users',
  columns: [
    {
      name: 'id',
      type: 'INT',
      length: '11',
      nullable: false,
      isPrimaryKey: true,
      isAutoIncrement: true,
      defaultValue: { tag: 'NO_DEFAULT' },
      comment: '',
      originalName: 'id',
    },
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
  ],
  indexes: [
    { name: 'PRIMARY', indexType: 'PRIMARY', columns: ['id'] },
    { name: 'idx_email', indexType: 'UNIQUE', columns: ['email'] },
    { name: 'idx_role_id', indexType: 'INDEX', columns: ['role_id'] },
  ],
  foreignKeys: [
    {
      name: 'fk_users_role',
      sourceColumn: 'role_id',
      referencedDatabase: 'app_db',
      referencedTable: 'roles',
      referencedColumn: 'id',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
      isComposite: false,
    },
  ],
  properties: DEFAULT_TABLE_PROPERTIES,
}

export const DEFAULT_NEW_COLUMN = {
  name: '',
  type: 'VARCHAR',
  length: '255',
  nullable: true,
  isPrimaryKey: false,
  isAutoIncrement: false,
  defaultValue: { tag: 'NO_DEFAULT' },
  comment: '',
  originalName: '',
}

export const DDL_DEBOUNCE_MS = 300
export const RAPID_EDIT_COUNT = 5
export const ROLE_ID_COLUMN_INDEX = 2
export const TINYINT_DISPLAY_LENGTH = '4'
export const VARCHAR_DEFAULT_LENGTH = '255'
export const INT_DISPLAY_LENGTH = '11'

export const CREATE_AUDIT_LOG_DDL_REQUEST = {
  request: {
    originalSchema: null,
    currentSchema: {
      tableName: 'audit_log',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: DEFAULT_TABLE_PROPERTIES,
    },
    database: 'app_db',
    mode: 'create',
  },
}

export function alterUsersDdlRequest(currentSchema: TableDesignerSchema) {
  return {
    request: {
      originalSchema: LOADED_USERS_SCHEMA,
      currentSchema: currentSchema,
      database: 'app_db',
      mode: 'alter',
    },
  }
}

export function usersSchemaWithEmailComment(comment: string): TableDesignerSchema {
  const [idColumn, emailColumn, roleIdColumn] = LOADED_USERS_SCHEMA.columns
  return {
    ...LOADED_USERS_SCHEMA,
    columns: [idColumn, { ...emailColumn, comment: comment }, roleIdColumn],
  }
}
