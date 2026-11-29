import { describe, it, expect, vi } from 'vitest'
import { expectToast, onPayload, overrideIpcCommands } from '../../../ipc-mock'
import { useQueryStore, activeQuerySurfaceRef } from '../../../../stores/query-store'
import { makeEditTable, makeTableColumnMeta } from '../../../helpers/column-meta-fixtures'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { flat } from '../../../helpers/query-test-utils'
import { bytesEnvelope } from '../../../../lib/blob-utils'
import {
  ALICE_BOB_ROWS,
  aliceBobExecuteQueryResult,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockNaturalAnalyzeResult,
  mockPrimaryKey,
  mockTableColumns,
  registerQueryEditStoreSetup,
} from '../../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  ALICE_BOB_WITH_CLONE_ROWS,
  BLOB_CLONE_ROW_ID,
  CLONED_ROW_ID,
  EXPECTED_EXECUTE_REEXECUTION_COUNT,
  LATEST_ONLY_ROWS,
  SECOND_EXECUTE_CALL,
  cloneRefreshExecuteResult,
  lateRefreshExecuteResult,
  newerQueryExecuteResult,
} from './row-save.fixtures'

const USERS_TABLE_KEY = 'testdb.users'
const PROJECTS_TABLE_KEY = 'testdb.projects'

registerQueryEditStoreSetup()

describe('saveCurrentRow inserts and clones', () => {
  it('inserts a cloned draft through the typed IPC boundary and re-executes the active result', async () => {
    const insertTableRowSpy = vi.fn()
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({ queryId: 'q-before' })
        }
        return cloneRefreshExecuteResult()
      },
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['id', CLONED_ROW_ID]]
      }),
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        database: TEST_DATABASE,
        table: 'users',
        values: {
          name: 'Alice',
          email: 'alice@test.com',
        },
      })
    )
    expect(executeQueryCount).toBe(EXPECTED_EXECUTE_REEXECUTION_COUNT)

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_WITH_CLONE_ROWS)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.selection.rowIndex).toBeNull()
    expect(tab.view.edit.isStale).toBe(false)
    expect(tab.view.slot.queryId).toBe('q-after')
  })

  it('keeps generated primary keys out of the insert payload but includes user-entered natural keys', async () => {
    const insertTableRowSpy = vi.fn()
    let executeQueryCount = 0
    const projectColumns = [
      { name: 'code', dataType: 'VARCHAR' },
      { name: 'name', dataType: 'VARCHAR' },
    ]

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({
            queryId: 'q-natural-before',
            columns: projectColumns,
            rows: [['p-001', 'Alpha']],
          })
        }
        return aliceBobExecuteQueryResult({
          queryId: 'q-natural-after',
          columns: projectColumns,
          rows: [
            ['p-001', 'Alpha'],
            ['p-002', 'Alpha'],
          ],
        })
      },
      analyze_query_for_edit: () => mockNaturalAnalyzeResult,
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['code', 'p-002']]
      }),
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM projects')
    await flushPendingCallbacks()
    await useQueryStore
      .getState()
      .setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), PROJECTS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))
    useQueryStore.getState().updateCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 0, 'p-002')

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        values: {
          code: 'p-002',
          name: 'Alpha',
        },
      })
    )
    expect(executeQueryCount).toBe(EXPECTED_EXECUTE_REEXECUTION_COUNT)
  })

  it('clones BLOB values as byte envelopes so the insert writes the bytes, not their base64 text', async () => {
    const insertTableRowSpy = vi.fn()

    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-blob-before',
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'name', dataType: 'VARCHAR' },
            { name: 'avatar_blob', dataType: 'BLOB' },
          ],
          rows: [[1, 'Alice', 'q80=']],
        }),
      analyze_query_for_edit: () => [
        makeEditTable({
          database: TEST_DATABASE,
          table: 'users',
          columns: [
            { ...mockTableColumns[0] },
            { ...mockTableColumns[1] },
            makeTableColumnMeta({ name: 'avatar_blob', dataType: 'BLOB', isBinary: true }),
          ],
          primaryKey: mockPrimaryKey,
        }),
      ],
      insert_table_row: onPayload((payload) => {
        insertTableRowSpy(payload)
        return [['id', BLOB_CLONE_ROW_ID]]
      }),
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const cloned = flat(TEST_TAB_ID)
    expect(cloned.view.edit.draftRow).toEqual([null, 'Alice', bytesEnvelope('q80=')])

    await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(insertTableRowSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        values: {
          name: 'Alice',
          avatar_blob: bytesEnvelope('q80='),
        },
      })
    )
  })

  it('marks the previous result stale and clears the clone draft when refresh fails after a successful insert', async () => {
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount > 1) {
          throw new Error('Refresh failed')
        }
        return aliceBobExecuteQueryResult({ queryId: 'q-before-stale' })
      },
      insert_table_row: () => [['id', CLONED_ROW_ID]],
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const result = await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))

    expect(result).toBe(true)
    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_ROWS)
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.edit.rowIndex).toBeNull()
    expect(tab.view.selection.rowIndex).toBeNull()
    expect(tab.view.edit.isStale).toBe(true)
    expect(tab.view.slot.queryId).toBe('q-before-stale')
    expect(tab.view.edit.saveError).toBeNull()
    await expectToast('error', 'could not be refreshed')
  })

  it('discards stale single-result insert refresh responses when queryId changes during await', async () => {
    const warnSpy = silenceConsole('warn')
    let resolveRefresh: (value: unknown) => void = () => {
      throw new Error('Expected delayed refresh resolver to be captured')
    }
    let executeQueryCount = 0

    overrideIpcCommands({
      execute_query: () => {
        executeQueryCount += 1
        if (executeQueryCount === 1) {
          return aliceBobExecuteQueryResult({ queryId: 'q-initial' })
        }
        if (executeQueryCount === SECOND_EXECUTE_CALL) {
          return new Promise((resolve) => {
            resolveRefresh = resolve
          })
        }
        return newerQueryExecuteResult()
      },
      insert_table_row: () => [['id', CLONED_ROW_ID]],
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const savePromise = useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TEST_TAB_ID))
    await flushPendingCallbacks()
    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM users WHERE id = 9')

    resolveRefresh(lateRefreshExecuteResult())
    await savePromise

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.slot.queryId).toBe('q-newer')
    expect(tab.rows).toEqual(LATEST_ONLY_ROWS)
    expect(warnSpy).not.toHaveBeenCalled()
  })
})
