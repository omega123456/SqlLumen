import type {
  ForeignKeyColumnInfo,
  PrimaryKeyInfo,
  QueryTableEditInfo,
  TableDataColumnMeta,
} from '../../types/schema'
import { TEST_DATABASE } from './test-constants'

export function makeTableColumnMeta(
  overrides: Partial<TableDataColumnMeta> = {}
): TableDataColumnMeta {
  return {
    name: 'name',
    dataType: 'varchar',
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
    hasDefault: false,
    columnDefault: null,
    isBinary: false,
    isBooleanAlias: false,
    isAutoIncrement: false,
    ...overrides,
  }
}

export function makeForeignKeyColumn(
  overrides: Partial<ForeignKeyColumnInfo> = {}
): ForeignKeyColumnInfo {
  return {
    columnName: 'owner_id',
    referencedDatabase: 'app',
    referencedTable: 'users',
    referencedColumn: 'id',
    constraintName: 'fk_owner',
    ...overrides,
  }
}

export function makePrimaryKey(
  keyColumns: string[] = ['id'],
  overrides: Partial<PrimaryKeyInfo> = {}
): PrimaryKeyInfo {
  return {
    keyColumns: keyColumns,
    hasAutoIncrement: true,
    isUniqueKeyFallback: false,
    ...overrides,
  }
}

export function makeEditTable(
  overrides: Partial<QueryTableEditInfo> & { table: string }
): QueryTableEditInfo {
  return {
    database: TEST_DATABASE,
    columns: [],
    primaryKey: makePrimaryKey(),
    foreignKeys: [],
    ...overrides,
  }
}
