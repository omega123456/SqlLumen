import { describe, it, expect, beforeEach } from 'vitest'
import { act } from '@testing-library/react'
import { ipc } from '../../ipc-mock'
import {
  useQueryStore,
  activeQuerySurfaceRef,
  type SingleResultState,
} from '../../../stores/query-store'
import { seedResultWindow } from '../../../lib/result-window-cache'
import type { QueryTableEditInfo } from '../../../types/schema'
import {
  makeEditTable,
  makePrimaryKey,
  makeTableColumnMeta,
} from '../../helpers/column-meta-fixtures'
import {
  makeTabState,
  rowsOf,
  windowedItem,
  windowedResponse,
  withRows,
} from '../../helpers/query-test-utils'
import { registerQueryEditStoreSetup, resultWith } from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  CLONE_INSERTED_ROW_ID,
  EXPECTED_PATCHED_WINDOW_ROWS,
  RERUN_WINDOW_BASE_INDICES,
  RERUN_WINDOW_ROWS,
  ROW_LIMIT_10,
  ROW_LIMIT_25,
  ROW_LIMIT_50,
  SEEDED_SORTED_BASE_INDICES,
  SEEDED_SORTED_WINDOW_ROWS,
  WINDOWED_COLUMNS,
  WINDOWED_EXPECTED_SPEC,
  WINDOWED_FILTERS,
  WINDOWED_INITIAL_VIEW_VERSION,
  WINDOWED_ROWS_AFTER_INSERT,
  WINDOWED_TAB_ID,
  WINDOWED_TOTAL_ROWS,
  WINDOWED_VIEW_ROW_COUNT,
} from './edit.fixtures'

registerQueryEditStoreSetup()

const TAB = WINDOWED_TAB_ID
const CONN = TEST_CONNECTION_ID

const SORTED_FILTERED = resultWith({
  resultStatus: 'success',
  latestKnownViewVersion: WINDOWED_INITIAL_VIEW_VERSION,
  lastExecutedSql: 'SELECT id, name FROM t',
  reExecutable: true,
  ...withRows(RERUN_WINDOW_ROWS),
  view: {
    slot: {
      queryId: 'q-old',
      columns: WINDOWED_COLUMNS,
      totalRows: WINDOWED_TOTAL_ROWS,
      viewVersion: WINDOWED_INITIAL_VIEW_VERSION,
    },
    spec: { filters: WINDOWED_FILTERS, sort: { column: 'name', direction: 'desc' } },
  },
})

function setTab(results: SingleResultState[], content = 'SELECT id, name FROM t'): void {
  act(() => {
    useQueryStore.setState({
      tabs: {
        [TAB]: makeTabState({
          content: content,
          tabStatus: 'success',
          connectionId: CONN,
          results: results,
        }),
      },
    })
  })
}

interface EditableWindowOptions {
  tableInfo: QueryTableEditInfo
  editableColumns: Map<number, boolean>
  selectedRowIndex?: number
}

function setEditableWindowedTab(options: EditableWindowOptions): void {
  const selection =
    options.selectedRowIndex === undefined ? undefined : { rowIndex: options.selectedRowIndex }
  setTab([
    resultWith(
      {
        view: {
          slot: { connectionId: CONN },
          selection: selection,
          editTarget: {
            tableName: 'db.t',
            tables: { 'db.t': options.tableInfo },
            editableColumns: options.editableColumns,
            bindings: new Map([
              [0, 'id'],
              [1, 'name'],
            ]),
            boundIndexByName: new Map([
              ['id', 0],
              ['name', 1],
            ]),
          },
        },
      },
      SORTED_FILTERED
    ),
  ])
}

describe('windowed results', () => {
  beforeEach(() => {
    ipc.override('analyze_query_for_edit', () => [])
  })

  describe('re-runs keep the view spec (D18)', () => {
    it('a row-limit change re-executes with the view spec and paints the returned window', async () => {
      setTab([SORTED_FILTERED])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-new',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          viewVersion: 1,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_50)
      })

      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({
          rowLimit: ROW_LIMIT_50,
          viewSpec: WINDOWED_EXPECTED_SPEC,
        }),
      ])
      expect(ipc.payloads('set_result_view')).toEqual([])
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.slot.queryId).toBe('q-new')
      expect(result.view.spec.sort?.column).toBe('name')
      expect(result.view.spec.filters).toEqual([WINDOWED_FILTERS[0]])
      expect(result.view.slot.viewRowCount).toBe(WINDOWED_VIEW_ROW_COUNT)
      expect(rowsOf(TAB)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('a multi-result re-execute passes the view spec to reexecute_single_result', async () => {
      setTab([
        SORTED_FILTERED,
        resultWith(
          {
            view: { slot: { queryId: 'q-other' }, spec: { filters: [], sort: null } },
          },
          SORTED_FILTERED
        ),
      ])
      ipc.override('reexecute_single_result', () =>
        windowedItem({
          queryId: 'q-new',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_25)
      })

      expect(ipc.payloads('reexecute_single_result')).toEqual([
        expect.objectContaining({
          resultIndex: 0,
          rowLimit: ROW_LIMIT_25,
          viewSpec: WINDOWED_EXPECTED_SPEC,
        }),
      ])
      expect(ipc.payloads('set_result_view')).toEqual([])
      expect(rowsOf(TAB, 0)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('omits the view spec when the result has no sort or filter', async () => {
      setTab([resultWith({ view: { spec: { sort: null, filters: [] } } }, SORTED_FILTERED)])
      ipc.override('execute_query', () => windowedResponse({ columns: WINDOWED_COLUMNS }))

      await act(async () => {
        await useQueryStore.getState().changeRowLimit(CONN, TAB, ROW_LIMIT_10)
      })

      expect('viewSpec' in ipc.requirePayload<Record<string, unknown>>('execute_query')).toBe(false)
    })

    it('restoring an expired single result re-runs once with the view spec', async () => {
      setTab([resultWith({ view: { residency: { isExpired: true } } }, SORTED_FILTERED)])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-restored',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_TOTAL_ROWS,
          viewRowCount: WINDOWED_VIEW_ROW_COUNT,
          firstWindow: {
            offset: 0,
            rows: RERUN_WINDOW_ROWS,
            baseIndices: RERUN_WINDOW_BASE_INDICES,
          },
        })
      )

      await act(async () => {
        await useQueryStore.getState().retryExpiredResult(TAB)
      })

      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({ viewSpec: WINDOWED_EXPECTED_SPEC }),
      ])
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.residency.isExpired).toBe(false)
      expect(result.view.spec.sort?.column).toBe('name')
      expect(rowsOf(TAB)).toEqual(RERUN_WINDOW_ROWS)
    })

    it('the re-run after a clone insert passes the view spec', async () => {
      const tableInfo: QueryTableEditInfo = makeEditTable({
        database: 'db',
        table: 't',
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
        primaryKey: makePrimaryKey(['id']),
      })
      setEditableWindowedTab({
        tableInfo: tableInfo,
        selectedRowIndex: 0,
        editableColumns: new Map([
          [0, false],
          [1, true],
        ]),
      })
      ipc.override('insert_table_row', () => [['id', CLONE_INSERTED_ROW_ID]])
      ipc.override('execute_query', () =>
        windowedResponse({
          queryId: 'q-after-insert',
          columns: WINDOWED_COLUMNS,
          totalRows: WINDOWED_ROWS_AFTER_INSERT,
        })
      )

      act(() => {
        useQueryStore.getState().cloneSelectedRow(activeQuerySurfaceRef(TAB))
      })
      await act(async () => {
        await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TAB))
      })

      expect(ipc.payloads('insert_table_row')).toEqual([
        expect.objectContaining({ database: 'db', table: 't', values: { name: 'Dana' } }),
      ])
      expect(ipc.payloads('execute_query')).toEqual([
        expect.objectContaining({ viewSpec: WINDOWED_EXPECTED_SPEC }),
      ])
      expect(useQueryStore.getState().tabs[TAB].results[0].view.slot.queryId).toBe('q-after-insert')
    })
  })

  describe('edits under a sort and filter', () => {
    it('saves the edited row by base index and patches the page cache in place', async () => {
      const tableInfo: QueryTableEditInfo = {
        database: 'db',
        table: 't',
        columns: [],
        primaryKey: { keyColumns: ['id'], hasAutoIncrement: true, isUniqueKeyFallback: false },
        foreignKeys: [],
      }
      setEditableWindowedTab({ tableInfo: tableInfo, editableColumns: new Map([[1, true]]) })
      seedResultWindow({
        route: 'query',
        connectionId: CONN,
        tabId: TAB,
        resultIndex: 0,
        queryId: 'q-old',
        viewVersion: WINDOWED_INITIAL_VIEW_VERSION,
        viewRowCount: WINDOWED_VIEW_ROW_COUNT,
        columns: WINDOWED_COLUMNS,
        window: {
          offset: 0,
          rows: SEEDED_SORTED_WINDOW_ROWS,
          baseIndices: SEEDED_SORTED_BASE_INDICES,
        },
      })
      ipc.override('update_table_row', () => undefined)
      ipc.override('update_result_cell', () => undefined)

      act(() => {
        useQueryStore.getState().startEditingRow(activeQuerySurfaceRef(TAB), 1)
        useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TAB), 1, 'Zed')
      })
      expect(useQueryStore.getState().tabs[TAB].results[0].view.edit.baseIndex).toBe(0)

      await act(async () => {
        expect(await useQueryStore.getState().saveCurrentRow(activeQuerySurfaceRef(TAB))).toBe(true)
      })

      expect(ipc.payloads('update_table_row')).toEqual([
        expect.objectContaining({
          originalPrimaryKeyValues: { id: 1 },
        }),
      ])
      expect(ipc.payloads('update_result_cell')).toEqual([
        expect.objectContaining({
          tabId: TAB,
          rowIndex: 0,
          resultIndex: 0,
          updates: { 1: 'Zed' },
        }),
      ])
      expect(rowsOf(TAB)).toEqual(EXPECTED_PATCHED_WINDOW_ROWS)
      const result = useQueryStore.getState().tabs[TAB].results[0]
      expect(result.view.slot.viewVersion).toBe(WINDOWED_INITIAL_VIEW_VERSION)
      expect(result.view.edit.state).toBeNull()
    })
  })
})
