import { makeEditTable, makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { makeTabState } from '../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

function usersEditTable() {
  return makeEditTable({
    database: 'test_db',
    table: 'users',
    columns: [
      makeTableColumnMeta({
        name: 'id',
        dataType: 'INT',
        isNullable: false,
        isPrimaryKey: true,
        isAutoIncrement: true,
      }),
      makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
    ],
  })
}

export function buildActiveEditingTabState() {
  return makeTabState({
    status: 'success',
    view: {
      mode: 'grid',
      slot: {
        columns: [
          { name: 'id', dataType: 'INT' },
          { name: 'name', dataType: 'VARCHAR' },
        ],
        totalRows: 2,
        queryId: 'q1',
        connectionId: TEST_CONNECTION_ID,
      },
      editTarget: {
        tableName: 'test_db.users',
        editableColumns: new Map([
          [0, false],
          [1, true],
        ]),
        bindings: new Map([
          [0, 'id'],
          [1, 'name'],
        ]),
        boundIndexByName: new Map([
          ['id', 0],
          ['name', 1],
        ]),
        tables: { 'test_db.users': usersEditTable() },
      },
      edit: {
        state: {
          rowKey: { id: 1 },
          originalValues: { id: 1, name: 'Alice' },
          currentValues: { id: 1, name: 'Alice' },
          modifiedColumns: new Set<string>(),
          isNewRow: false,
        },
        rowIndex: 0,
      },
    },
    rows: [
      [1, 'Alice'],
      [2, 'Bob'],
    ],
    lastExecutedSql: 'SELECT id, name FROM users',
  })
}
