import { describe, it, expect } from 'vitest'
import { ipc, overrideIpcCommands } from '../../ipc-mock'
import {
  useQueryStore,
  isEditableSelectSql,
  activeQuerySurfaceRef,
} from '../../../stores/query-store'
import { silenceConsole } from '../../helpers/console-test-utils'
import { flat, ID_INT_COLUMNS } from '../../helpers/query-test-utils'
import {
  aliceBobExecuteQueryResult,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockAnalyzeResult,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import {
  CHANGE_ROW_LIMIT_VALUE,
  DML_AFFECTED_ROWS,
  DML_EXECUTION_TIME_MS,
  USERS_TABLE_KEY,
} from './edit.fixtures'

registerQueryEditStoreSetup()

describe('useQueryStore — executeQuery background analysis', () => {
  it('populates editTableMetadata after successful query with columns', async () => {
    await executeAndAnalyze()

    const tab = flat(TEST_TAB_ID)
    const tables = Object.values(tab.view.editTarget.tables)
    expect(tables.map((table) => table.table)).toEqual(['users'])
    expect(tab.view.editTarget.tables[USERS_TABLE_KEY]).toBeDefined()
    expect(tab.isAnalyzingQuery).toBe(false)
  })

  it('does not analyze for DML results (no columns)', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-dml',
          columns: [],
          rows: [],
          executionTimeMs: DML_EXECUTION_TIME_MS,
          affectedRows: DML_AFFECTED_ROWS,
        }),
      analyze_query_for_edit: () => {
        throw new Error('Should not be called for DML')
      },
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'DELETE FROM users')
    await flushPendingCallbacks()

    expect(Object.keys(flat(TEST_TAB_ID).view.editTarget.tables)).toEqual([])
  })

  it('handles analysis failure gracefully', async () => {
    const consoleSpy = silenceConsole('error')
    overrideIpcCommands({
      execute_query: () => aliceBobExecuteQueryResult({ columns: ID_INT_COLUMNS, rows: [[1]] }),
      analyze_query_for_edit: () => {
        throw new Error('Analysis failed')
      },
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT 1')
    await flushPendingCallbacks()

    expect(consoleSpy).not.toHaveBeenCalled()

    const tab = flat(TEST_TAB_ID)
    expect(tab.isAnalyzingQuery).toBe(false)
    expect(Object.keys(tab.view.editTarget.tables)).toEqual([])
    expect(tab.resultStatus).toBe('success')
  })

  it('does not analyze for SHOW/DESCRIBE/EXPLAIN even when columns are returned', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-show',
          columns: [{ name: 'Tables_in_db', dataType: 'VARCHAR' }],
          rows: [['users'], ['orders'], ['products']],
          executionTimeMs: DML_EXECUTION_TIME_MS,
        }),
      analyze_query_for_edit: () => {
        throw new Error('Should not be called for SHOW')
      },
    })

    await useQueryStore.getState().executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SHOW TABLES')
    await flushPendingCallbacks()

    const tab = flat(TEST_TAB_ID)
    expect(Object.keys(tab.view.editTarget.tables)).toEqual([])
    expect(tab.isAnalyzingQuery).toBe(false)
    expect(tab.resultStatus).toBe('success')
  })

  it('discards stale analysis when queryId has changed', async () => {
    const analysisResolvers: Array<(tables: unknown[]) => void> = []
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-' + Math.random(),
          columns: ID_INT_COLUMNS,
          rows: [[1]],
        }),
      analyze_query_for_edit: () =>
        new Promise((resolve) => {
          analysisResolvers.push(resolve)
        }),
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users')
    const [resolveFirstAnalysis] = analysisResolvers

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM orders')

    resolveFirstAnalysis(mockAnalyzeResult)
    await flushPendingCallbacks()

    expect(Object.keys(flat(TEST_TAB_ID).view.editTarget.tables)).toEqual([])
  })
})

describe('isEditableSelectSql', () => {
  it('returns true for SELECT queries', () => {
    expect(isEditableSelectSql('SELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('  select id from t')).toBe(true)
    expect(isEditableSelectSql('SELECT 1')).toBe(true)
  })

  it('returns true for WITH (CTE) queries', () => {
    expect(isEditableSelectSql('WITH cte AS (SELECT 1) SELECT * FROM cte')).toBe(true)
    expect(isEditableSelectSql('  with RECURSIVE cte AS (...) SELECT ...')).toBe(true)
  })

  it('returns false for SHOW/DESCRIBE/EXPLAIN', () => {
    expect(isEditableSelectSql('SHOW TABLES')).toBe(false)
    expect(isEditableSelectSql('DESCRIBE users')).toBe(false)
    expect(isEditableSelectSql('DESC users')).toBe(false)
    expect(isEditableSelectSql('EXPLAIN SELECT * FROM users')).toBe(false)
  })

  it('returns false for DML/DDL', () => {
    expect(isEditableSelectSql('INSERT INTO users VALUES (1)')).toBe(false)
    expect(isEditableSelectSql('UPDATE users SET name = "foo"')).toBe(false)
    expect(isEditableSelectSql('DELETE FROM users')).toBe(false)
    expect(isEditableSelectSql('CREATE TABLE t (id INT)')).toBe(false)
    expect(isEditableSelectSql('DROP TABLE t')).toBe(false)
  })

  it('returns false for null/empty', () => {
    expect(isEditableSelectSql(null)).toBe(false)
    expect(isEditableSelectSql('')).toBe(false)
    expect(isEditableSelectSql('  ')).toBe(false)
  })

  it('returns true for SELECT with leading block comments', () => {
    expect(isEditableSelectSql('/* note */ SELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('/* a */ /* b */ SELECT 1')).toBe(true)
    expect(isEditableSelectSql('  /* spaced */ SELECT id FROM t')).toBe(true)
  })

  it('returns true for SELECT with leading line comments (-- style)', () => {
    expect(isEditableSelectSql('-- comment\nSELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('-- a\n-- b\nSELECT 1')).toBe(true)
  })

  it('returns true for SELECT with leading # comments', () => {
    expect(isEditableSelectSql('# comment\nSELECT * FROM users')).toBe(true)
    expect(isEditableSelectSql('# a\n# b\nSELECT 1')).toBe(true)
  })

  it('returns true for SELECT with mixed leading comments', () => {
    expect(isEditableSelectSql('/* block */ -- line\nSELECT 1')).toBe(true)
    expect(isEditableSelectSql('-- line\n/* block */ SELECT 1')).toBe(true)
    expect(isEditableSelectSql('# hash\n/* block */ SELECT 1')).toBe(true)
  })

  it('returns true for SELECT with nested block comments', () => {
    expect(isEditableSelectSql('/* outer /* inner */ still outer */ SELECT 1')).toBe(true)
  })

  it('returns false for non-SELECT with leading comments', () => {
    expect(isEditableSelectSql('/* note */ SHOW TABLES')).toBe(false)
    expect(isEditableSelectSql('-- comment\nINSERT INTO t VALUES (1)')).toBe(false)
    expect(isEditableSelectSql('# hash\nUPDATE t SET x = 1')).toBe(false)
  })
})

describe('useQueryStore — changeRowLimit clears edit state', () => {
  it('clears edit mode, editableColumnMap, editTableMetadata, editState, and editingRowIndex', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Changed')

    const before = flat(TEST_TAB_ID)
    expect(before.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(before.view.edit.state).not.toBeNull()
    expect(before.view.editTarget.editableColumns.size).toBeGreaterThan(0)
    expect(Object.keys(before.view.editTarget.tables)).toEqual([USERS_TABLE_KEY])
    expect(before.view.edit.rowIndex).toBe(0)

    await useQueryStore
      .getState()
      .changeRowLimit(TEST_CONNECTION_ID, TEST_TAB_ID, CHANGE_ROW_LIMIT_VALUE)
    await flushPendingCallbacks()

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBeNull()
    expect(after.view.edit.state).toBeNull()
    expect(after.view.editTarget.editableColumns.size).toBe(0)
    expect(after.view.editTarget.bindings.size).toBe(0)
    expect(after.view.editTarget.boundIndexByName.size).toBe(0)
    expect(after.view.edit.rowIndex).toBeNull()
    expect(after.resultStatus).toBe('success')
  })
})

describe('useQueryStore — sortResults sort-clear clears edit state', () => {
  it('clearing a sort keeps edit mode but drops the editing row (no re-run)', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Changed')

    const before = flat(TEST_TAB_ID)
    expect(before.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(before.view.edit.state).not.toBeNull()

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: null })
    await flushPendingCallbacks()

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(after.view.editTarget.editableColumns.size).toBeGreaterThan(0)
    expect(after.view.edit.state).toBeNull()
    expect(after.view.edit.rowIndex).toBeNull()
    expect(after.view.edit.baseIndex).toBeNull()
    expect(after.resultStatus).toBe('success')
    expect(ipc.payloads('execute_query')).toEqual([expect.objectContaining({ tabId: TEST_TAB_ID })])
  })

  it('does not clear edit state for normal sort (asc/desc)', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    await useQueryStore
      .getState()
      .sortResults(activeQuerySurfaceRef(TEST_TAB_ID), { column: 'id', direction: 'asc' })

    const after = flat(TEST_TAB_ID)
    expect(after.view.editTarget.tableName).toBe(USERS_TABLE_KEY)
    expect(after.view.editTarget.editableColumns.size).toBeGreaterThan(0)
  })
})
