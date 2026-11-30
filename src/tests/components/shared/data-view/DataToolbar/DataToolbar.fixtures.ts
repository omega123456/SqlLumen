import type { MakeTabStateOverrides } from '../../../../helpers/query-test-utils'
export const COPY_ROWS: unknown[][] = [
  [1, 'Ada'],
  [2, 'Grace'],
  [3, 'Linus, Jr.'],
]

export const COPY_CHECKED_INDICES = [2, 0]

export const DELETABLE_ROWS: unknown[][] = [
  [1, 'a'],
  [2, 'b'],
  [3, 'c'],
]

export const DELETABLE_CHECKED_INDICES = [0, 2]

export const SINGLE_DELETE_REMOVE_RESPONSE = { viewVersion: 2, viewRowCount: 2, totalRows: 2 }
export const CHECKED_DELETE_REMOVE_RESPONSE = { viewVersion: 2, viewRowCount: 1, totalRows: 1 }
export const EXPECTED_SINGLE_DELETED_PRIMARY_KEYS = [{ id: 2 }]
export const EXPECTED_CHECKED_DELETED_PRIMARY_KEYS = [{ id: 1 }, { id: 3 }]

export const PAGED_TABLE_ROWS: unknown[][] = [
  [1, 'Alice'],
  [2, 'Bob'],
]

export const EXPECTED_WINDOWED_COPY_FETCH_LIMITS = [2000, 1000]

export const EDITING_USER_ROW_TAB_STATE: MakeTabStateOverrides = {
  status: 'success',
  view: {
    slot: {
      columns: [
        { name: 'id', dataType: 'INT' },
        { name: 'name', dataType: 'VARCHAR' },
      ],
    },
    selection: { rowIndex: 0 },
    editTarget: {
      tableName: 'users',
      editableColumns: new Map([
        [0, false],
        [1, true],
      ]),
      bindings: new Map([
        [0, 'id'],
        [1, 'name'],
      ]),
      tables: {
        users: {
          database: 'app',
          table: 'users',
          columns: [],
          primaryKey: {
            keyColumns: ['id'],
            hasAutoIncrement: false,
            isUniqueKeyFallback: false,
          },
        },
      },
    },
    edit: {
      rowIndex: 0,
      state: {
        rowKey: { id: 1 },
        originalValues: { id: 1, name: 'Alice' },
        currentValues: { id: 1, name: 'Alicia' },
        modifiedColumns: new Set(['name']),
        isNewRow: false,
      },
    },
  },
  rows: [[1, 'Alice']],
}

export const ORDERED_ROW_ACTION_NAMES = [
  'Add row',
  'Clone row',
  'Delete row',
  'Save changes',
  'Discard changes',
]
