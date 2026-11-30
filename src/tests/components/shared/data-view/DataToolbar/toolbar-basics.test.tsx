import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ID_INT_COLUMNS, flat } from '../../../../helpers/query-test-utils'
import { COPY_CHECKED_INDICES, COPY_ROWS } from './DataToolbar.fixtures'
import { expectToast } from '../../../../ipc-mock'
import { setupTabState, renderToolbar, setUpDataToolbarTest, tabId } from './test-helpers'

const SAMPLE_ROW_COUNT = 10
const STATUS_BAR_ROW_COUNT = 42
const STATUS_BAR_DURATION_MS = 51
const STATUS_BAR_ROW_LIMIT = 500

beforeEach(() => {
  setUpDataToolbarTest()
})

describe('DataToolbar', () => {
  it('renders with data-testid="result-toolbar"', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { totalRows: SAMPLE_ROW_COUNT, columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.getByTestId('result-toolbar')).toBeInTheDocument()
  })

  it('leaves the row count, timing and errors to the status bar', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { totalRows: STATUS_BAR_ROW_COUNT, columns: ID_INT_COLUMNS } },
      totalTimeMs: STATUS_BAR_DURATION_MS,
      autoLimitApplied: true,
      appliedRowLimit: STATUS_BAR_ROW_LIMIT,
    })
    renderToolbar()
    const toolbar = screen.getByTestId('result-toolbar')
    expect(toolbar).not.toHaveTextContent('42 rows')
    expect(toolbar).not.toHaveTextContent('51 ms')
    expect(toolbar).not.toHaveTextContent('row limit applied')
    expect(screen.queryByTestId('status-area')).not.toBeInTheDocument()
  })

  it('does not render pagination controls', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.queryByLabelText('Previous page')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Next page')).not.toBeInTheDocument()
    expect(screen.queryByTestId('page-size-select')).not.toBeInTheDocument()
  })

  it('disables copying when no rows are checked', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      rows: [[1]],
      checkedRowIndices: [],
    })
    renderToolbar()
    expect(screen.getByTestId('btn-copy-selected-rows')).toBeDisabled()
  })

  it('copies checked rows in display order with unsaved edits applied to mixed-case columns', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    setupTabState(tabId, {
      status: 'success',
      view: {
        slot: {
          columns: [
            { name: 'id', dataType: 'INT' },
            { name: 'Name', dataType: 'VARCHAR' },
          ],
        },
        editTarget: {
          tableName: 'users',
          boundIndexByName: new Map([
            ['id', 0],
            ['name', 1],
          ]),
        },
        edit: {
          rowIndex: 0,
          baseIndex: 0,
          state: {
            rowKey: { id: 1 },
            originalValues: { id: 1, Name: 'Ada' },
            currentValues: { id: 1, Name: 'Ada L.' },
            modifiedColumns: new Set(['Name']),
            isNewRow: false,
          },
        },
      },
      rows: COPY_ROWS,
      checkedRowIndices: COPY_CHECKED_INDICES,
    })
    renderToolbar()

    await user.click(screen.getByTestId('btn-copy-selected-rows'))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('id,Name\r\n1,Ada L.\r\n3,"Linus, Jr."\r\n')
    })
    await expectToast('success', '2 row(s) copied to clipboard.')
    writeText.mockRestore()
  })

  it('shows an error toast when copying query-result rows fails', async () => {
    const user = userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValue(new Error('clipboard denied'))
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
      rows: [[1]],
      checkedRowIndices: [0],
    })
    renderToolbar()

    await user.click(screen.getByTestId('btn-copy-selected-rows'))

    await waitFor(() => expect(writeText).toHaveBeenCalled())
    await expectToast('error', 'Copy failed')
    await expectToast('error', "Couldn't load all selected rows. Nothing was copied. Try again.")
    writeText.mockRestore()
  })

  it('renders view mode toggle buttons', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.getByTestId('view-mode-grid')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-form')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-text')).toBeInTheDocument()
  })

  it('sets view mode to form when form button clicked', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    fireEvent.click(screen.getByTestId('view-mode-form'))
    expect(flat(tabId).view.mode).toBe('form')
  })

  it('sets view mode to text when text button clicked', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    fireEvent.click(screen.getByTestId('view-mode-text'))
    expect(flat(tabId).view.mode).toBe('text')
  })

  it('renders export button', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.getByTestId('export-button')).toBeInTheDocument()
    expect(screen.getByText('Export')).toBeInTheDocument()
  })

  it('export button is enabled when results exist', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.getByTestId('export-button')).not.toBeDisabled()
  })

  it('export button is disabled when no results (idle)', () => {
    setupTabState(tabId, { status: 'idle' })
    renderToolbar()
    expect(screen.getByTestId('export-button')).toBeDisabled()
  })

  it('opens export dialog when export button clicked', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    fireEvent.click(screen.getByTestId('export-button'))
    expect(flat(tabId).view.prompts.isExportOpen).toBe(true)
  })

  it('has correct data-testid attributes', () => {
    setupTabState(tabId, {
      status: 'success',
      view: { slot: { columns: ID_INT_COLUMNS } },
    })
    renderToolbar()
    expect(screen.getByTestId('result-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-grid')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-form')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-text')).toBeInTheDocument()
    expect(screen.getByTestId('export-button')).toBeInTheDocument()
  })
})
