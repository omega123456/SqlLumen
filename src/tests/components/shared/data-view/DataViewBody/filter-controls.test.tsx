import { fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { expectToast } from '../../../../ipc-mock'
import { overrideQueryResultCommands, resultWith } from '../../../../helpers/query-store-fixtures'
import { useQueryStore, type SingleResultState } from '../../../../../stores/query-store'
import { makeTabState, withRows } from '../../../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../../helpers/test-constants'
import * as DataGridViewModule from '../../../../../components/shared/data-view/DataGridView'
import { useToastStore } from '../../../../../stores/toast-store'
import { SECOND_ROW_ID } from './DataViewBody.fixtures'
import { renderBody } from './test-helpers'

const TWO_TOTAL_ROWS = 2

describe('filter button and dialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useQueryStore.setState({ tabs: {} })
    useToastStore.setState({ toasts: [] })
    vi.clearAllMocks()

    overrideQueryResultCommands()

    vi.spyOn(DataGridViewModule.DataGridView, 'type').mockImplementation(() => (
      <div data-testid="grid-view">Grid Mock</div>
    ))
  })

  function setupQueryTab(resultOverrides: object = {}) {
    const result: SingleResultState = resultWith(
      resultOverrides,
      resultWith({
        view: {
          slot: {
            columns: [
              { name: 'id', dataType: 'INT' },
              { name: 'name', dataType: 'VARCHAR' },
            ],
            totalRows: TWO_TOTAL_ROWS,
            queryId: 'q1',
          },
        },
        resultStatus: 'success',
        ...withRows([
          [1, 'Alice'],
          [SECOND_ROW_ID, 'Bob'],
        ]),
      })
    )

    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          tabStatus: 'success',
          connectionId: TEST_CONNECTION_ID,
          results: [result],
        }),
      },
    })
  }

  describe('Filter button state', () => {
    it('filter button is disabled when no columns', () => {
      setupQueryTab({ ...withRows([]), view: { slot: { columns: [] } } })
      renderBody()
      expect(screen.getByTestId('btn-filter')).toBeDisabled()
    })
  })

  describe('Clear filter', () => {
    it('clicking clear filter directly clears filters and shows toast', async () => {
      setupQueryTab({
        ...withRows([[1, 'Alice']]),
        view: {
          slot: { totalRows: TWO_TOTAL_ROWS },
          spec: { filters: [{ column: 'name', operator: '==', value: 'Alice' }] },
        },
      })
      renderBody()

      fireEvent.click(screen.getByTestId('btn-clear-filter'))

      await waitFor(() => {
        const result = useQueryStore.getState().tabs[TEST_TAB_ID].results[0]
        expect(result.view.spec.filters).toEqual([])
      })

      await expectToast('success', 'Filters cleared')
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    })

    it('disables both filter buttons while a row is being edited', () => {
      setupQueryTab({
        view: {
          spec: { filters: [{ column: 'name', operator: '==', value: 'Alice' }] },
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
      })
      renderBody()
      expect(screen.getByTestId('btn-filter')).toBeDisabled()
      expect(screen.getByTestId('btn-clear-filter')).toBeDisabled()
    })
  })

  describe('Filter auto-populate from selectedCell', () => {
    it('filter dialog auto-populates with selected cell value', async () => {
      setupQueryTab({ view: { selection: { cell: { columnKey: 'name', value: 'Alice' } } } })
      renderBody()

      fireEvent.click(screen.getByTestId('btn-filter'))
      expect(screen.getByTestId('filter-dialog')).toBeInTheDocument()

      expect(screen.queryByTestId('filter-empty-state')).not.toBeInTheDocument()
      expect(screen.getByTestId('filter-row')).toBeInTheDocument()
      expect(screen.getByTestId('filter-column-select-0')).toHaveTextContent('name')
      expect(screen.getByTestId('filter-operator-select-0')).toHaveTextContent('==')
      expect(screen.getByTestId('filter-value-input')).toHaveValue('Alice')
      await waitFor(() => {
        expect(screen.getByTestId('filter-value-input')).toHaveFocus()
      })
    })

    it('filter dialog auto-populates IS NULL when cell value is null', () => {
      setupQueryTab({ view: { selection: { cell: { columnKey: 'name', value: null } } } })
      renderBody()

      fireEvent.click(screen.getByTestId('btn-filter'))
      expect(screen.getByTestId('filter-dialog')).toBeInTheDocument()

      expect(screen.queryByTestId('filter-empty-state')).not.toBeInTheDocument()
      expect(screen.getByTestId('filter-row')).toBeInTheDocument()
    })

    it('filter dialog opens with empty state when no selected cell and no filters', () => {
      setupQueryTab({ view: { selection: { cell: null }, spec: { filters: [] } } })
      renderBody()

      fireEvent.click(screen.getByTestId('btn-filter'))
      expect(screen.getByTestId('filter-dialog')).toBeInTheDocument()
      expect(screen.getByTestId('filter-empty-state')).toBeInTheDocument()
    })
  })
})
