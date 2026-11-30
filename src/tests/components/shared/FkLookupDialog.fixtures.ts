import { makePrimaryKey, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'

export const FK_LOOKUP_RESPONSE = {
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'int',
      isNullable: false,
      isPrimaryKey: true,
      isUniqueKey: true,
    }),
    makeTableColumnMeta({ name: 'label', dataType: 'varchar' }),
    makeTableColumnMeta({ name: 'enabled', dataType: 'tinyint', isNullable: false }),
  ],
  rows: [[1, 'One', '\u0001']],
  currentPage: 1,
  pageSize: 100,
  primaryKey: makePrimaryKey(['id']),
  executionTimeMs: 12,
}
