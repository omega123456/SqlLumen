import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { CompactSelection, GridCellKind, type GridSelection } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { BOTH_CHECKED_ROW_INDICES } from './CanvasBaseGridView.fixtures'
import { mockGlideDataGrid, rows, columns, installGlideDataGridStub } from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('header click cycles sorted columns from unsorted to ascending to descending to clear', () => {
    const onSortChange = vi.fn()
    const { rerender } = render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onSortChange={onSortChange}
      />
    )
    let props = lastGridProps<{ onHeaderClicked: (index: number) => void }>(mockGlideDataGrid)
    props.onHeaderClicked(0)
    expect(onSortChange).toHaveBeenLastCalledWith('name', 'ASC')

    rerender(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        sortColumn="name"
        sortDirection="ASC"
        onSortChange={onSortChange}
      />
    )
    props = lastGridProps<{ onHeaderClicked: (index: number) => void }>(mockGlideDataGrid)
    props.onHeaderClicked(0)
    expect(onSortChange).toHaveBeenLastCalledWith('name', 'DESC')

    rerender(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        sortColumn="name"
        sortDirection="DESC"
        onSortChange={onSortChange}
      />
    )
    props = lastGridProps<{ onHeaderClicked: (index: number) => void }>(mockGlideDataGrid)
    props.onHeaderClicked(0)
    expect(onSortChange).toHaveBeenLastCalledWith(null, null)
  })

  it('row click selects the row and notifies the cell and row selection callbacks', async () => {
    const onCellSelectionChange = vi.fn()
    const onSelectedRowChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onCellSelectionChange={onCellSelectionChange}
        onSelectedRowChange={onSelectedRowChange}
      />
    )
    const props = lastGridProps<{
      onCellClicked: (cell: readonly [number, number], event: unknown) => void
    }>(mockGlideDataGrid)
    act(() => props.onCellClicked([0, 0], {}))
    await waitFor(() =>
      expect(onCellSelectionChange).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'grid-pointer',
      })
    )
    expect(onSelectedRowChange).toHaveBeenCalledWith(rows[0], 0)
  })

  it('context menu callback fires through context menu bridge', async () => {
    const onRowClick = vi.fn()
    render(
      <CanvasBaseGridView rows={rows} columns={columns} editState={null} onRowClick={onRowClick} />
    )
    const props = lastGridProps<{
      onCellContextMenu: (cell: readonly [number, number], event: unknown) => void
    }>(mockGlideDataGrid)
    act(() => props.onCellContextMenu([0, 0], {}))
    await waitFor(() => {
      expect(onRowClick).toHaveBeenCalledWith(rows[0], 'name')
    })
  })

  it('info-cell click triggers virtual popover callback', () => {
    const onInfoCellClick = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onInfoCellClick={onInfoCellClick}
        showInfoColumn={true}
      />
    )
    const props = lastGridProps<{
      onCellClicked: (
        cell: readonly [number, number],
        event: { bounds: { x: number; y: number; width: number; height: number } }
      ) => void
    }>(mockGlideDataGrid)
    act(() => props.onCellClicked([1, 0], { bounds: { x: 1, y: 2, width: 3, height: 4 } }))
    expect(onInfoCellClick).toHaveBeenCalledWith(rows[0], expect.any(DOMRect))
  })

  it('clicking the info affordance opens the popover without selecting the row', () => {
    const onInfoCellClick = vi.fn()
    const onRowClick = vi.fn()
    const onCellSelectionChange = vi.fn()
    const onSelectedRowChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onInfoCellClick={onInfoCellClick}
        onRowClick={onRowClick}
        onCellSelectionChange={onCellSelectionChange}
        onSelectedRowChange={onSelectedRowChange}
        showInfoColumn={true}
      />
    )

    const props = lastGridProps<{
      onCellClicked: (
        cell: readonly [number, number],
        event: {
          bounds: { x: number; y: number; width: number; height: number }
          localEventX?: number
        }
      ) => void
    }>(mockGlideDataGrid)

    act(() =>
      props.onCellClicked([1, 0], {
        bounds: { x: 1, y: 2, width: 120, height: 32 },
        localEventX: 110,
      })
    )

    expect(onInfoCellClick).toHaveBeenCalledWith(rows[0], expect.any(DOMRect))
    expect(onRowClick).not.toHaveBeenCalled()
    expect(onCellSelectionChange).not.toHaveBeenCalled()
    expect(onSelectedRowChange).not.toHaveBeenCalled()
  })

  it('renders prefix checkbox columns as boolean cells and reports edits', () => {
    const onCellValueChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={[{ ...rows[0], __selected: true }]}
        columns={columns}
        editState={null}
        onCellValueChange={onCellValueChange}
        prefixColumns={[
          {
            key: '__selected',
            name: '',
            width: 34,
            resizable: false,
            sortable: false,
            cellKind: 'checkbox',
          },
        ]}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => unknown
      onCellEdited: (cell: readonly [number, number], value: unknown) => void
    }>(mockGlideDataGrid)

    expect(props.getCellContent([0, 0])).toEqual(
      expect.objectContaining({
        kind: GridCellKind.Boolean,
        data: true,
        allowOverlay: false,
        readonly: false,
      })
    )

    act(() =>
      props.onCellEdited([0, 0], {
        kind: GridCellKind.Boolean,
        data: false,
        allowOverlay: false,
        readonly: false,
      })
    )

    expect(onCellValueChange).toHaveBeenCalledWith(0, '__selected', false)
  })

  it('double-click triggers row double-click callback', () => {
    const onRowDoubleClicked = vi.fn()
    const onRowClick = vi.fn()
    const onCellSelectionChange = vi.fn()
    const onSelectedRowChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onRowDoubleClicked={onRowDoubleClicked}
        onRowClick={onRowClick}
        onCellSelectionChange={onCellSelectionChange}
        onSelectedRowChange={onSelectedRowChange}
      />
    )
    const props = lastGridProps<{
      onCellDoubleClicked: (cell: readonly [number, number]) => void
    }>(mockGlideDataGrid)
    act(() => props.onCellDoubleClicked([0, 0]))
    expect(onRowDoubleClicked).toHaveBeenCalledWith(rows[0])
    expect(onRowClick).not.toHaveBeenCalled()
    expect(onCellSelectionChange).not.toHaveBeenCalled()
    expect(onSelectedRowChange).not.toHaveBeenCalled()
  })

  it('Enter key on selected row calls row double-click callback', () => {
    const onRowDoubleClicked = vi.fn()
    const { rerender } = render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        selectedRowIndex={0}
        onRowDoubleClicked={onRowDoubleClicked}
      />
    )
    rerender(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        selectedRowIndex={0}
        onRowDoubleClicked={onRowDoubleClicked}
      />
    )
    const props = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    props.onKeyDown({ key: 'Enter', preventDefault: preventDefault })
    expect(preventDefault).toHaveBeenCalled()
    expect(onRowDoubleClicked).toHaveBeenCalledWith(rows[0])
  })

  it('does not mirror active row clicks into row-marker selection', async () => {
    const onSelectedRowChange = vi.fn()
    const onRowMarkersChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        rowMarkers="checkbox"
        onSelectedRowChange={onSelectedRowChange}
        onRowMarkersChange={onRowMarkersChange}
      />
    )

    let props = lastGridProps<{
      onCellClicked: (cell: readonly [number, number], event: unknown) => void
      selection?: { rows: { length: number } }
    }>(mockGlideDataGrid)

    act(() => props.onCellClicked([0, 0], {}))

    await waitFor(() => expect(onSelectedRowChange).toHaveBeenCalledWith(rows[0], 0))

    props = lastGridProps<typeof props>(mockGlideDataGrid)
    expect(props.selection?.rows.length ?? 0).toBe(0)
    expect(onRowMarkersChange).not.toHaveBeenCalled()
  })

  it('clears row-marker checkmarks when resetSelectionKey changes', () => {
    const onRowMarkersChange = vi.fn()
    const multiRow = [
      { id: 1, name: 'alpha' },
      { id: 2, name: 'beta' },
    ]
    const { rerender } = render(
      <CanvasBaseGridView
        rows={multiRow}
        columns={columns}
        editState={null}
        rowMarkers="checkbox"
        onRowMarkersChange={onRowMarkersChange}
        resetSelectionKey={0}
      />
    )

    const captureProps = () =>
      lastGridProps<{
        onSelectionChange: (selection: GridSelection) => void
        selection?: GridSelection
      }>(mockGlideDataGrid)

    // Simulate the user checking both row markers via the grid.
    act(() => {
      captureProps().onSelectionChange({
        columns: CompactSelection.empty(),
        rows: CompactSelection.empty().add(0).add(1),
      })
    })
    expect(captureProps().selection?.rows.toArray() ?? []).toEqual(BOTH_CHECKED_ROW_INDICES)

    // Bumping resetSelectionKey (what a caller does after a bulk delete clears
    // the store's checked set) must clear the grid's visual checkmarks.
    rerender(
      <CanvasBaseGridView
        rows={multiRow}
        columns={columns}
        editState={null}
        rowMarkers="checkbox"
        onRowMarkersChange={onRowMarkersChange}
        resetSelectionKey={1}
      />
    )
    expect(captureProps().selection?.rows.toArray() ?? []).toEqual([])
  })
})
