import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { expectToast } from '../../../../ipc-mock'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { stubClipboard } from '../../../../helpers/dom-test-utils'
import { mockGlideDataGrid, rows, columns, installGlideDataGridStub } from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('copies, cuts, pastes, and dismisses the grid clipboard context menu', async () => {
    const user = userEvent.setup()
    const { writeText, readText } = stubClipboard({
      readText: vi.fn<() => Promise<string>>().mockResolvedValue('pasted'),
    })
    const onCellValueChange = vi.fn()
    const onCellClipboardEdit = vi.fn(async () => true)
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[{ ...columns[0], editable: true }]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onCellValueChange={onCellValueChange}
        onCellClipboardEdit={onCellClipboardEdit}
        testId="clipboard-grid"
      />
    )

    fireEvent.contextMenu(screen.getByTestId('clipboard-grid'))
    expect(screen.getByTestId('clipboard-grid-clipboard-menu')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith('alpha')

    fireEvent.contextMenu(screen.getByTestId('clipboard-grid'))
    await user.click(screen.getByRole('menuitem', { name: 'Cut' }))
    expect(writeText).toHaveBeenLastCalledWith('alpha')
    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', '')

    fireEvent.contextMenu(screen.getByTestId('clipboard-grid'))
    await user.click(screen.getByRole('menuitem', { name: 'Paste' }))
    expect(readText).toHaveBeenCalled()
    await waitFor(() =>
      expect(onCellClipboardEdit).toHaveBeenCalledWith({
        rowIdx: 0,
        rowData: rows[0],
        columnKey: 'name',
        action: 'paste',
        text: 'pasted',
      })
    )

    fireEvent.contextMenu(screen.getByTestId('clipboard-grid'))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('clipboard-grid-clipboard-menu')).not.toBeInTheDocument()
  })

  it('pastes only the first line of a multi-line block in array mode and warns', async () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const onCellClipboardEdit = vi.fn(async () => true)
    const twoColumns = [
      { ...columns[0], editable: true },
      { ...columns[0], key: 'note', displayName: 'Note', editable: true },
    ]
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={twoColumns}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name', 'note'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
        onCellClipboardEdit={onCellClipboardEdit}
      />
    )
    const props = lastGridProps<{
      onPaste: (
        target: readonly [number, number],
        values: readonly (readonly string[])[]
      ) => boolean
    }>(mockGlideDataGrid)
    let accepted = true
    await act(async () => {
      accepted = props.onPaste(
        [0, 0],
        [
          ['n1', 'm1'],
          ['n2', 'm2'],
        ]
      )
    })
    // Glide's own block paste is never used.
    expect(accepted).toBe(false)
    expect(onCellClipboardEdit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ rowIdx: 0, columnKey: 'name', text: 'n1' })
    )
    expect(onCellValueChange.mock.calls).toEqual([[0, 'note', 'm1']])
    expect(onRowsChange).toHaveBeenCalledWith(expect.any(Array), {
      indexes: [0],
      column: expect.objectContaining({ key: 'note' }),
    })
    await expectToast('warning', 'Pasted one row')
  })

  it('cuts selection with Ctrl+X keyboard shortcut', async () => {
    const { writeText } = stubClipboard()
    const onCellValueChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onCellValueChange={onCellValueChange}
      />
    )
    const props = lastGridProps<{
      onKeyDown: (event: {
        key: string
        ctrlKey: boolean
        metaKey?: boolean
        preventDefault: () => void
      }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    await act(async () =>
      props.onKeyDown({ key: 'x', ctrlKey: true, preventDefault: preventDefault })
    )
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('alpha'))
    expect(preventDefault).toHaveBeenCalled()
    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', '')
  })

  it('clearing a range copies only the changed rows', () => {
    const onRowsChange = vi.fn()
    const threeRows = [
      { id: 1, name: 'alpha', info: 'SELECT 1' },
      { id: 2, name: 'beta', info: 'SELECT 2' },
      { id: 3, name: 'gamma', info: 'SELECT 3' },
    ]
    render(
      <CanvasBaseGridView
        rows={threeRows}
        columns={columns}
        editState={null}
        onCellValueChange={vi.fn()}
        onRowsChange={onRowsChange}
      />
    )
    const props = lastGridProps<{
      onDelete: (selection: {
        current?: { range: { x: number; y: number; width: number; height: number }; rangeStack: [] }
        rows: Iterable<number>
        columns: Iterable<number>
      }) => boolean
    }>(mockGlideDataGrid)

    act(() => {
      props.onDelete({
        current: { range: { x: 0, y: 1, width: 1, height: 1 }, rangeStack: [] },
        rows: [],
        columns: [],
      })
    })

    const [nextRows, data] = onRowsChange.mock.lastCall as [
      Array<Record<string, unknown>>,
      { indexes: number[] },
    ]
    expect(data.indexes).toEqual([1])
    expect(nextRows).toEqual([threeRows[0], { ...threeRows[1], name: '' }, threeRows[2]])
    expect(nextRows[0]).toBe(threeRows[0])
    expect(nextRows[2]).toBe(threeRows[2])
    expect(nextRows[1]).not.toBe(threeRows[1])
    expect(threeRows[1].name).toBe('beta')
  })
})
