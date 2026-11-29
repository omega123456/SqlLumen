import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { makeTabState } from '../../helpers/query-test-utils'
import { makeEditTable, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { overrideQueryResultCommands } from '../../helpers/query-store-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { ResultPanel } from '../../../components/query-editor/ResultPanel'
import * as DataGridViewModule from '../../../components/shared/data-view/DataGridView'
import type { DataViewSource } from '../../../components/shared/data-view/data-view-source'

const SAMPLE_ROW_COUNT = 2
const BOB_USER_ID = 2

describe('edit callback stability (focus-loss regression)', () => {
  const capturedSourcesByRender: DataViewSource[] = []

  beforeEach(() => {
    useQueryStore.setState({ tabs: {} })
    capturedSourcesByRender.length = 0

    overrideQueryResultCommands()

    vi.spyOn(DataGridViewModule.DataGridView, 'type').mockImplementation(
      ({ source }: { source: DataViewSource }) => {
        capturedSourcesByRender.push(source)
        return <div data-testid="result-grid-view">Grid Mock</div>
      }
    )
  })

  describe('ResultPanel edit-mode callback stability (focus-loss regression)', () => {
    function renderWithActiveEditing() {
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({
            status: 'success',
            view: {
              mode: 'grid',
              slot: {
                columns: [
                  { name: 'id', dataType: 'INT' },
                  { name: 'name', dataType: 'VARCHAR' },
                ],
                totalRows: SAMPLE_ROW_COUNT,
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
                tables: {
                  'test_db.users': makeEditTable({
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
                  }),
                },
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
              [BOB_USER_ID, 'Bob'],
            ],
            lastExecutedSql: 'SELECT id, name FROM users',
          }),
        },
      })
      return render(<ResultPanel tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
    }

    it('keeps the grid source stable across consecutive cell syncs', () => {
      renderWithActiveEditing()

      const initialSource = capturedSourcesByRender[capturedSourcesByRender.length - 1]

      act(() => {
        useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'A')
      })
      act(() => {
        useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Al')
      })
      act(() => {
        useQueryStore.getState().syncCellValue(activeQuerySurfaceRef(TEST_TAB_ID), 1, 'Ali')
      })

      expect(capturedSourcesByRender.every((source) => source === initialSource)).toBe(true)
      expect(
        useQueryStore.getState().tabs[TEST_TAB_ID].results[0].view.edit.state?.currentValues.name
      ).toBe('Ali')
    })
  })
})
