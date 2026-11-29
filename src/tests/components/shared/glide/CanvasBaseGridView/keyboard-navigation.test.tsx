import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  mockGlideDataGrid,
  mockSelectCell,
  rows,
  columns,
  foreignKey,
  installGlideDataGridStub,
} from './test-helpers'
import { ID_NAME_EMAIL_COLUMNS, ID_NAME_EMAIL_ROWS } from './CanvasBaseGridView.fixtures'

type ColumnNavigationGridProps = {
  onKeyDown: (event: {
    key: string
    shiftKey?: boolean
    preventDefault: () => void
    cancel?: () => void
  }) => void
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('guards cell clicks and restores focus when navigation is denied', async () => {
    const onCellClickGuard = vi.fn().mockResolvedValue({
      proceed: false,
      restoreFocus: true,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: true,
    })
    const onSelectedCellChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onCellClickGuard={onCellClickGuard}
        onSelectedCellChange={onSelectedCellChange}
      />
    )
    const props = lastGridProps<{
      onCellClicked: (cell: readonly [number, number], event: unknown) => void
    }>(mockGlideDataGrid)

    act(() => props.onCellClicked([0, 0], {}))
    await waitFor(() => expect(onCellClickGuard).toHaveBeenCalled())
    expect(onSelectedCellChange).not.toHaveBeenCalled()
  })

  it('supports keyboard navigation and FK action shortcut', async () => {
    const onSelectedRowChange = vi.fn()
    const onFkCellAction = vi.fn()
    const fkColumns = [{ ...columns[0], foreignKey }]
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={fkColumns}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onSelectedRowChange={onSelectedRowChange}
        onFkCellAction={onFkCellAction}
      />
    )
    const props = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void; cancel?: () => void }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    const cancel = vi.fn()
    act(() => props.onKeyDown({ key: 'ArrowDown', preventDefault: preventDefault, cancel: cancel }))
    expect(onSelectedRowChange).toHaveBeenCalledWith(rows[0], 0)
    act(() => props.onKeyDown({ key: 'ArrowUp', preventDefault: preventDefault, cancel: cancel }))
    expect(onSelectedRowChange).toHaveBeenCalledWith(rows[0], 0)
    props.onKeyDown({ key: 'F4', preventDefault: preventDefault, cancel: cancel })
    await waitFor(() =>
      expect(onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'keyboard',
      })
    )
    expect(cancel).toHaveBeenCalled()
  })

  it('ArrowLeft, ArrowRight, Tab and leaving an editor with Tab move selection between columns', () => {
    const onSelectedCellChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={ID_NAME_EMAIL_ROWS}
        columns={ID_NAME_EMAIL_COLUMNS}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 1 }}
        onSelectedCellChange={onSelectedCellChange}
      />
    )

    const props = lastGridProps<ColumnNavigationGridProps>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    const cancel = vi.fn()

    // ArrowRight from column 1 should move to column 2
    act(() =>
      props.onKeyDown({ key: 'ArrowRight', preventDefault: preventDefault, cancel: cancel })
    )
    expect(onSelectedCellChange).toHaveBeenCalledWith({ rowIdx: 0, idx: 2 })
    expect(preventDefault).toHaveBeenCalled()
    expect(cancel).toHaveBeenCalled()

    onSelectedCellChange.mockClear()
    preventDefault.mockClear()
    cancel.mockClear()

    // ArrowLeft from column 1 should move to column 0
    act(() => props.onKeyDown({ key: 'ArrowLeft', preventDefault: preventDefault, cancel: cancel }))
    expect(onSelectedCellChange).toHaveBeenCalledWith({ rowIdx: 0, idx: 0 })
    expect(preventDefault).toHaveBeenCalled()
    expect(cancel).toHaveBeenCalled()

    onSelectedCellChange.mockClear()
    cancel.mockClear()
    act(() =>
      props.onKeyDown({
        key: 'Tab',
        shiftKey: false,
        preventDefault: preventDefault,
        cancel: cancel,
      })
    )
    expect(onSelectedCellChange).toHaveBeenLastCalledWith({ rowIdx: 0, idx: 2 })
    expect(cancel).toHaveBeenCalled()
    act(() =>
      props.onKeyDown({
        key: 'Tab',
        shiftKey: true,
        preventDefault: preventDefault,
        cancel: cancel,
      })
    )
    expect(onSelectedCellChange).toHaveBeenLastCalledWith({ rowIdx: 0, idx: 0 })

    const finishEditing = lastGridProps<{
      onFinishedEditing: (value: undefined, movement: readonly [number, number]) => void
    }>(mockGlideDataGrid).onFinishedEditing
    onSelectedCellChange.mockClear()
    act(() => finishEditing(undefined, [0, 0]))
    expect(onSelectedCellChange).not.toHaveBeenCalled()
    act(() => finishEditing(undefined, [1, 0]))
    expect(onSelectedCellChange).toHaveBeenCalledWith({ rowIdx: 0, idx: 2 })
  })

  it('ArrowLeft at first column and ArrowRight at last column clamp to boundaries', () => {
    const onSelectedCellChange = vi.fn()

    // Start at column 0, pressing ArrowLeft should stay at column 0
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onSelectedCellChange={onSelectedCellChange}
      />
    )

    const props = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void; cancel?: () => void }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    const cancel = vi.fn()

    // With only one column, ArrowRight at column 0 should clamp to column 0
    act(() =>
      props.onKeyDown({ key: 'ArrowRight', preventDefault: preventDefault, cancel: cancel })
    )
    expect(mockSelectCell).toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      { shouldFocusCell: true, enableEditor: false }
    )

    mockSelectCell.mockClear()

    // ArrowLeft at column 0 should clamp to column 0
    act(() => props.onKeyDown({ key: 'ArrowLeft', preventDefault: preventDefault, cancel: cancel }))
    expect(mockSelectCell).toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      { shouldFocusCell: true, enableEditor: false }
    )
  })

  it('uses the click guard during keyboard row navigation when requested', async () => {
    const onCellClickGuard = vi.fn(async () => ({
      proceed: true,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: true,
    }))
    const onCellSelectionChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={[...rows, { id: 2, name: 'beta', info: 'SELECT 2' }]}
        columns={[{ ...columns[0], editable: true }]}
        editState={null}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        editableColumnKeys={new Set(['name'])}
        runCellClickGuardOnKeyboardSelection={true}
        onCellClickGuard={onCellClickGuard}
        onCellSelectionChange={onCellSelectionChange}
      />
    )

    const props = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void; cancel?: () => void }) => void
    }>(mockGlideDataGrid)

    const preventDefault = vi.fn()
    const cancel = vi.fn()
    act(() => props.onKeyDown({ key: 'ArrowDown', preventDefault: preventDefault, cancel: cancel }))

    await waitFor(() =>
      expect(onCellClickGuard).toHaveBeenCalledWith({
        rowIdx: 1,
        columnKey: 'name',
        rowData: { id: 2, name: 'beta', info: 'SELECT 2' },
        source: 'keyboard',
      })
    )
    expect(onCellSelectionChange).toHaveBeenCalledWith({
      rowIdx: 0,
      columnKey: 'name',
      rowData: rows[0],
      source: 'keyboard',
    })
    expect(mockSelectCell).toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      { shouldFocusCell: true, enableEditor: true }
    )
    expect(cancel).toHaveBeenCalled()
  })
})
