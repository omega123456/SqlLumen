import { describe, it, expect } from 'vitest'
import { ipc, expectToast, overrideIpcCommands } from '../../ipc-mock'
import { bytesEnvelope } from '../../../lib/blob-utils'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import type { QueryTableEditInfo } from '../../../types/schema'
import { flat, ID_INT_COLUMNS } from '../../helpers/query-test-utils'
import { loadTablePage } from '../../helpers/table-data-test-utils'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../helpers/column-meta-fixtures'
import { tableSurfaceRef, useTableDataStore } from '../../../stores/table-data-store'
import { setSelectedRow } from '../../../stores/data-view/view-actions'
import { cloneSelectedRow } from '../../../stores/data-view/row-clone'
import { saveCurrentRow } from '../../../stores/data-view/row-save'
import {
  ALICE_BOB_ROWS,
  aliceBobExecuteQueryResult,
  beginEditingFirstRow,
  executeAndAnalyze,
  flushPendingCallbacks,
  mockAnalyzeResult,
  mockNaturalAnalyzeResult,
  mockPrimaryKey,
  registerQueryEditStoreSetup,
} from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'

const USERS_TABLE_KEY = 'testdb.users'
const PROJECTS_TABLE_KEY = 'testdb.projects'
const FILES_TABLE_KEY = 'testdb.files'
const DRAFT_ROW_INDEX = 2
const TWO_ROW_COUNT = 2
const TWO_ROWS_RANGE: [number, number] = [0, TWO_ROW_COUNT]
const SECOND_ROW_RANGE: [number, number] = [1, TWO_ROW_COUNT]
const FAST_QUERY_EXECUTION_MS = 5
const FILE_ROW_ID = 7
const SMALL_BLOB_BYTE_LENGTH = 3
const OVERSIZED_BLOB_BYTE_LENGTH = 20_000_000
const SMALL_BLOB_PLACEHOLDER = '[BLOB - 3 B]'
const OVERSIZED_BLOB_PLACEHOLDER = '[BLOB - 20 MB]'

registerQueryEditStoreSetup()

describe('cloneSelectedRow', () => {
  it('creates one unsaved insert draft with blank primary key values and copied non-key values', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(ALICE_BOB_ROWS)
    expect(tab.view.selection.rowIndex).toBe(DRAFT_ROW_INDEX)
    expect(tab.view.edit.rowIndex).toBe(DRAFT_ROW_INDEX)
    expect(tab.view.edit.baseIndex).toBeNull()
    expect(tab.view.edit.draftRow).toEqual([null, 'Alice', 'alice@test.com'])
    expect(tab.view.edit.state?.isNewRow).toBe(true)
    expect(tab.view.edit.state?.rowKey).toEqual({ id: null })
    expect(tab.view.edit.state?.originalValues).toEqual({
      id: null,
      name: 'Alice',
      email: 'alice@test.com',
    })
    expect(tab.view.edit.state?.currentValues).toEqual({
      id: null,
      name: 'Alice',
      email: 'alice@test.com',
    })
    expect(tab.view.edit.state?.modifiedColumns.has('name')).toBe(true)
    expect(tab.view.edit.state?.modifiedColumns.has('email')).toBe(true)
    expect(tab.view.edit.state?.modifiedColumns.has('id')).toBe(false)
  })

  it('copies natural primary-key values into the clone instead of leaving them blank', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-natural',
          columns: [
            { name: 'code', dataType: 'VARCHAR' },
            { name: 'name', dataType: 'VARCHAR' },
          ],
          rows: [['p-001', 'Alpha']],
        }),
      analyze_query_for_edit: () => mockNaturalAnalyzeResult,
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

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.draftRow).toEqual(['p-001', 'Alpha'])
    expect(tab.view.edit.state?.currentValues.code).toBe('p-001')
    expect(tab.view.edit.state?.modifiedColumns.has('code')).toBe(true)
  })

  it('clones the only checkbox-checked row and refuses while several rows are checked', async () => {
    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)

    useQueryStore.getState().setCheckedRanges(activeQuerySurfaceRef(TEST_TAB_ID), [TWO_ROWS_RANGE])
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.edit.draftRow).toBeNull()

    useQueryStore
      .getState()
      .setCheckedRanges(activeQuerySurfaceRef(TEST_TAB_ID), [SECOND_ROW_RANGE])
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.edit.draftRow).toEqual([null, 'Bob', 'bob@test.com'])
  })

  it('clones a row when edit metadata is using a unique-key fallback', async () => {
    const fallbackAnalyzeResult: QueryTableEditInfo[] = [
      {
        ...mockAnalyzeResult[0],
        primaryKey: {
          ...mockPrimaryKey,
          isUniqueKeyFallback: true,
        },
      },
    ]

    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-fallback',
          rows: [ALICE_BOB_ROWS[0]],
        }),
      analyze_query_for_edit: () => fallbackAnalyzeResult,
    })

    await executeAndAnalyze()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.view.edit.draftRow).toEqual([null, 'Alice', 'alice@test.com'])
    expect(tab.view.edit.state?.isNewRow).toBe(true)
  })

  it('refuses clone when current row has unsaved edits that would be lost', async () => {
    await beginEditingFirstRow()
    useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Unsaved')

    const before = flat(TEST_TAB_ID)
    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual(before.rows)
    expect(tab.view.edit.rowIndex).toBe(0)
    expect(tab.view.edit.state?.isNewRow).toBe(false)
    expect(tab.view.edit.state?.currentValues.name).toBe('Unsaved')
    await expectToast('error', 'Save or discard')
  })

  it('does not create a clone draft when no non-primary bound columns can produce an insert payload', async () => {
    overrideIpcCommands({
      execute_query: () =>
        aliceBobExecuteQueryResult({
          queryId: 'q-no-clone-path',
          columns: ID_INT_COLUMNS,
          rows: [[1]],
          executionTimeMs: FAST_QUERY_EXECUTION_MS,
        }),
      analyze_query_for_edit: () => [
        makeEditTable({
          database: TEST_DATABASE,
          table: 'users',
          columns: [
            makeTableColumnMeta({
              name: 'id',
              dataType: 'INT',
              isNullable: false,
              isPrimaryKey: true,
              isAutoIncrement: true,
            }),
            makeTableColumnMeta({ name: 'server_only', dataType: 'VARCHAR' }),
          ],
          primaryKey: makePrimaryKey(['id']),
        }),
      ],
    })

    await useQueryStore
      .getState()
      .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT id FROM users')
    await flushPendingCallbacks()
    await useQueryStore.getState().setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), USERS_TABLE_KEY)
    useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)

    useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

    const tab = flat(TEST_TAB_ID)
    expect(tab.rows).toEqual([[1]])
    expect(tab.view.edit.state).toBeNull()
    expect(tab.view.selection.rowIndex).toBe(0)
  })

  describe('stored BLOB cells', () => {
    const blobTable: QueryTableEditInfo = {
      ...mockAnalyzeResult[0],
      table: 'files',
      columns: [
        mockAnalyzeResult[0].columns[0],
        makeTableColumnMeta({ name: 'photo', dataType: 'BLOB', isBinary: true }),
        makeTableColumnMeta({ name: 'scan', dataType: 'BLOB', isBinary: true }),
      ],
    }

    async function editFileRow() {
      overrideIpcCommands({
        execute_query: () =>
          aliceBobExecuteQueryResult({
            queryId: 'q-files',
            columns: [
              { name: 'id', dataType: 'INT' },
              { name: 'photo', dataType: 'BLOB' },
              { name: 'scan', dataType: 'BLOB' },
            ],
            rows: [[FILE_ROW_ID, SMALL_BLOB_PLACEHOLDER, OVERSIZED_BLOB_PLACEHOLDER]],
          }),
        analyze_query_for_edit: () => [blobTable],
      })
      await useQueryStore
        .getState()
        .executeQuery(TEST_CONNECTION_ID, TEST_TAB_ID, 'SELECT * FROM files')
      await flushPendingCallbacks()
      await useQueryStore
        .getState()
        .setEditMode(activeQuerySurfaceRef(TEST_TAB_ID), FILES_TABLE_KEY)
      useQueryStore.getState().setSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID), 0)
    }

    it('loads placeholder cells by primary key and leaves BLOBs over 10 MB empty with a warning', async () => {
      await editFileRow()
      ipc.overridePayload('fetch_blob_value', (request) => {
        if (request?.column === 'photo') {
          return { base64: 'U1FM', byteLength: SMALL_BLOB_BYTE_LENGTH, tooLarge: false }
        }
        return { base64: null, byteLength: OVERSIZED_BLOB_BYTE_LENGTH, tooLarge: true }
      })

      await useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

      expect(ipc.payloads('fetch_blob_value')).toEqual([
        expect.objectContaining({ column: 'photo', primaryKeyPairs: [['id', FILE_ROW_ID]] }),
        expect.objectContaining({ column: 'scan', primaryKeyPairs: [['id', FILE_ROW_ID]] }),
      ])
      const tab = flat(TEST_TAB_ID)
      expect(tab.view.edit.draftRow).toEqual([null, bytesEnvelope('U1FM'), null])
      expect(tab.view.edit.state?.modifiedColumns).toEqual(new Set(['photo']))
      await expectToast('warning', 'Some BLOB values were not copied')
    })

    it('opens no draft and reports an error when a stored BLOB cannot be loaded', async () => {
      await editFileRow()
      ipc.override('fetch_blob_value', () => {
        throw new Error('connection lost')
      })

      await useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TEST_TAB_ID))

      expect(flat(TEST_TAB_ID).view.edit.draftRow).toBeNull()
      await expectToast('error', 'Clone failed')
    })
  })

  describe('stored BLOB cells on the table route', () => {
    const BLOB_TAB_ID = 'tab-blob'
    const BLOB_REF = tableSurfaceRef(BLOB_TAB_ID)

    async function setupTabWithStoredBlob() {
      ipc.override('get_table_foreign_keys', () => [])
      await loadTablePage(BLOB_TAB_ID, {
        columns: [
          makeTableColumnMeta({
            name: 'id',
            dataType: 'bigint',
            isPrimaryKey: true,
            isAutoIncrement: true,
          }),
          makeTableColumnMeta({ name: 'photo', dataType: 'blob', isBinary: true }),
          makeTableColumnMeta({ name: 'total', dataType: 'decimal', isGenerated: true }),
          makeTableColumnMeta({ name: 'caption', dataType: 'varchar' }),
        ],
        rows: [[1, SMALL_BLOB_PLACEHOLDER, '9.50', 'beach']],
        primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
      })
      setSelectedRow(BLOB_REF, 0)
    }

    function blobTabEdit() {
      return useTableDataStore.getState().tabs[BLOB_TAB_ID]?.view.edit
    }

    it('copies the stored BLOB bytes into the clone so saving writes the real bytes', async () => {
      await setupTabWithStoredBlob()
      ipc.override('fetch_blob_value', () => ({
        base64: 'AQID',
        byteLength: SMALL_BLOB_BYTE_LENGTH,
        tooLarge: false,
      }))

      await cloneSelectedRow(BLOB_REF)

      expect(ipc.payloads('fetch_blob_value')).toEqual([
        expect.objectContaining({ column: 'photo', primaryKeyPairs: [['id', 1]] }),
      ])
      expect(blobTabEdit()?.draftRow).toEqual([null, bytesEnvelope('AQID'), null, 'beach'])

      await saveCurrentRow(BLOB_REF)

      expect(ipc.payloads('insert_table_row')).toEqual([
        expect.objectContaining({ values: { photo: bytesEnvelope('AQID'), caption: 'beach' } }),
      ])
    })

    it('leaves a BLOB over the fetch limit out of the clone and warns about it', async () => {
      await setupTabWithStoredBlob()
      ipc.override('fetch_blob_value', () => ({
        base64: null,
        byteLength: OVERSIZED_BLOB_BYTE_LENGTH,
        tooLarge: true,
      }))

      await cloneSelectedRow(BLOB_REF)

      expect(blobTabEdit()?.draftRow).toEqual([null, null, null, 'beach'])
      expect(blobTabEdit()?.state?.modifiedColumns.has('photo')).toBe(false)
      await expectToast('warning', 'photo')
    })

    it('creates no draft and reports the failure when the BLOB cannot be fetched', async () => {
      await setupTabWithStoredBlob()
      ipc.override('fetch_blob_value', () => {
        throw new Error('connection lost')
      })

      await cloneSelectedRow(BLOB_REF)

      expect(blobTabEdit()?.state).toBeNull()
      await expectToast('error', 'connection lost')
    })
  })
})
