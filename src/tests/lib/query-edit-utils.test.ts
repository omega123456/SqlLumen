import { describe, it, expect } from 'vitest'
import type { ColumnMeta, TableDataColumnMeta } from '../../types/schema'
import {
  findAmbiguousColumns,
  buildEditableColumnMap,
  buildQueryEditColumnBindings,
  validateKeyColumnsPresent,
  buildRowEditState,
} from '../../lib/query-edit-utils'
import { TEST_DATABASE } from '../helpers/test-constants'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function col(name: string, dataType = 'VARCHAR'): ColumnMeta {
  return { name, dataType }
}

function tableCol(name: string, overrides: Partial<TableDataColumnMeta> = {}): TableDataColumnMeta {
  return {
    name: name,
    dataType: 'VARCHAR',
    isBooleanAlias: false,
    isNullable: true,
    isPrimaryKey: false,
    isUniqueKey: false,
    hasDefault: false,
    columnDefault: null,
    isBinary: false,
    isAutoIncrement: false,
    ...overrides,
  }
}

function queryTable(
  table: string,
  columns: TableDataColumnMeta[],
  database = TEST_DATABASE
): {
  database: string
  table: string
  columns: TableDataColumnMeta[]
  primaryKey: { keyColumns: string[]; hasAutoIncrement: boolean; isUniqueKeyFallback: boolean }
  foreignKeys: []
} {
  return {
    database: database,
    table: table,
    columns: columns,
    primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
    foreignKeys: [],
  }
}

const THIRD_COLUMN_INDEX = 2
const SAMPLE_USER_ID = 42

const userTableColumns = [tableCol('id'), tableCol('name'), tableCol('email')]

// ---------------------------------------------------------------------------
// findAmbiguousColumns
// ---------------------------------------------------------------------------

describe('findAmbiguousColumns', () => {
  it('returns empty set for empty input', () => {
    expect(findAmbiguousColumns([])).toEqual(new Set())
  })

  it('returns empty set when no duplicates', () => {
    const columns = [col('id'), col('name'), col('email')]
    expect(findAmbiguousColumns(columns)).toEqual(new Set())
  })
})

// ---------------------------------------------------------------------------
// buildEditableColumnMap
// ---------------------------------------------------------------------------

describe('buildEditableColumnMap', () => {
  it('marks non-matching and generated columns as not editable', () => {
    const resultCols = [col('id'), col('computed_field'), col('total')]
    const tableCols = [tableCol('id'), tableCol('total', { isGenerated: true })]
    const ambiguous = new Set<string>()

    const map = buildEditableColumnMap({
      resultColumns: resultCols,
      tableColumns: tableCols,
      ambiguousNames: ambiguous,
    })
    expect(map.get(0)).toBe(true)
    expect(map.get(1)).toBe(false)
    expect(map.get(THIRD_COLUMN_INDEX)).toBe(false)
  })

  it('excludes ambiguous columns', () => {
    const resultCols = [col('id'), col('name'), col('id')]
    const tableCols = [tableCol('id'), tableCol('name')]
    const ambiguous = new Set(['id'])

    const map = buildEditableColumnMap({
      resultColumns: resultCols,
      tableColumns: tableCols,
      ambiguousNames: ambiguous,
    })
    expect(map.get(0)).toBe(false)
    expect(map.get(1)).toBe(true)
    expect(map.get(THIRD_COLUMN_INDEX)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// validateKeyColumnsPresent
// ---------------------------------------------------------------------------

describe('validateKeyColumnsPresent', () => {
  it('returns valid when all keys are present', () => {
    const resultCols = [col('id'), col('name')]
    const result = validateKeyColumnsPresent({
      primaryKeyColumns: ['id'],
      resultColumns: resultCols,
      ambiguousNames: new Set(),
    })
    expect(result.valid).toBe(true)
    expect(result.missingColumns).toEqual([])
  })

  it('handles compound key where some columns are missing', () => {
    const resultCols = [col('id'), col('name')]
    const result = validateKeyColumnsPresent({
      primaryKeyColumns: ['id', 'tenant_id'],
      resultColumns: resultCols,
      ambiguousNames: new Set(),
    })
    expect(result.valid).toBe(false)
    expect(result.missingColumns).toEqual(['tenant_id'])
  })
})

describe('buildQueryEditColumnBindings', () => {
  it('supports leading SQL comments before the SELECT list', () => {
    const resultCols = [col('id'), col('name')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: '/* lead */\n-- second\n# third\nSELECT id, name FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(
      new Map([
        [0, 'id'],
        [1, 'name'],
      ])
    )
  })

  it('falls back to direct name matching when sql is unavailable', () => {
    const resultCols = [col('id'), col('name')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: null,
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(
      new Map([
        [0, 'id'],
        [1, 'name'],
      ])
    )
  })

  it('does not bind aliases when the query has no FROM clause', () => {
    const resultCols = [col('id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT 1 AS id',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map())
  })

  it('returns no bindings when leading comments are unterminated', () => {
    const resultCols = [col('id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: '/* unfinished comment',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map())
  })

  it('returns no bindings when a leading line comment has no newline', () => {
    const resultCols = [col('id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: '-- comment only',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map())
  })

  it('handles inline comments, strings, and schema-qualified identifiers in the select list', () => {
    const resultCols = [col('literal_text'), col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: "SELECT /* inline */ 'FROM, literal' AS literal_text, `testdb`.`users`.`id` AS user_id FROM `testdb`.`users`",
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[1, 'id']]))
  })

  it('handles escaped quotes, nested expressions, and double-quoted literals', () => {
    const resultCols = [col('label'), col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: `SELECT CONCAT("a, b", 'O\\'Brien', users.name) AS label, users.id AS user_id FROM users`,
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[1, 'id']]))
  })

  it('handles line comments inside the select list', () => {
    const resultCols = [col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT -- comment\n users.id AS user_id FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[0, 'id']]))
  })

  it('handles hash comments inside the select list', () => {
    const resultCols = [col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT # comment\n users.id AS user_id FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[0, 'id']]))
  })

  it('returns no projection bindings when result column count does not match the parsed select list', () => {
    const resultCols = [col('id'), col('extra')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT users.id FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[0, 'id']]))
  })

  it('resolves schema-qualified wildcard bindings', () => {
    const resultCols = [col('id'), col('name'), col('email')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT testdb.users.* FROM testdb.users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(
      new Map([
        [0, 'id'],
        [1, 'name'],
        [THIRD_COLUMN_INDEX, 'email'],
      ])
    )
  })

  it('resolves schema-qualified aliases back to the target table', () => {
    const resultCols = [col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT u.id AS user_id FROM testdb.users AS u',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map([[0, 'id']]))
  })

  it('drops duplicate bindings that point to the same target column', () => {
    const resultCols = [col('id'), col('id_alias')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT users.id, users.id AS id_alias FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map())
  })

  it('does not bind DISTINCT-wrapped aliased key columns until projection parsing supports them', () => {
    const resultCols = [col('user_id')]
    const usersTable = queryTable('users', userTableColumns)

    const bindings = buildQueryEditColumnBindings({
      sql: 'SELECT DISTINCT users.id AS user_id FROM users',
      resultColumns: resultCols,
      targetTable: usersTable,
      queryTablesInOrder: [usersTable],
    })

    expect(bindings).toEqual(new Map())
  })
})

// ---------------------------------------------------------------------------
// buildRowEditState
// ---------------------------------------------------------------------------

describe('buildRowEditState', () => {
  it('extracts editable column values by index', () => {
    const resultCols = [col('id'), col('name'), col('email')]
    const editableMap = new Map([
      [0, true],
      [1, true],
      [THIRD_COLUMN_INDEX, false],
    ])
    const row = [SAMPLE_USER_ID, 'Alice', 'alice@test.com']

    const state = buildRowEditState({
      row: row,
      resultColumns: resultCols,
      editableMap: editableMap,
      primaryKeyColumnNames: ['id'],
    })

    expect(state.originalValues).toEqual({ id: SAMPLE_USER_ID, name: 'Alice' })
    expect(state.currentValues).toEqual({ id: SAMPLE_USER_ID, name: 'Alice' })
    expect(state.modifiedColumns).toEqual(new Set())
    expect(state.isNewRow).toBe(false)
  })

  it('populates rowKey for compound PK', () => {
    const resultCols = [col('tenant_id'), col('user_id'), col('name')]
    const editableMap = new Map([
      [0, true],
      [1, true],
      [THIRD_COLUMN_INDEX, true],
    ])
    const row = [1, SAMPLE_USER_ID, 'Charlie']

    const state = buildRowEditState({
      row: row,
      resultColumns: resultCols,
      editableMap: editableMap,
      primaryKeyColumnNames: ['tenant_id', 'user_id'],
    })
    expect(state.rowKey).toEqual({ tenant_id: 1, user_id: SAMPLE_USER_ID })
  })
})
