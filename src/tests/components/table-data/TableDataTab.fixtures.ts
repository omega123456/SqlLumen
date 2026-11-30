import { makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import type { TablePageFixture } from '../../helpers/table-data-test-utils'

export const KEYED_PAGE: TablePageFixture = {
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'bigint',
      isPrimaryKey: true,
      isNullable: false,
      isAutoIncrement: true,
    }),
    makeTableColumnMeta({ name: 'name', dataType: 'varchar', isNullable: true }),
  ],
  rows: [
    [1, 'Alice'],
    [2, 'Bob'],
  ],
  primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
}

export const KEYLESS_PAGE: TablePageFixture = {
  columns: [makeTableColumnMeta({ name: 'id', dataType: 'bigint', isNullable: false })],
  rows: [[1]],
  primaryKey: null,
}

export const FAILED_WINDOW_RANGE: [number, number] = [0, 2]
export const EXPORT_TARGET_PAGE = 3
export const DEFAULT_EXPORT_PAGE_SIZE = 1000
