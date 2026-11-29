import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  OUT_OF_RANGE_PASTE_TARGET,
  SCROLLED_REGION,
  SCROLL_TRANSLATE_X,
  SCROLL_TRANSLATE_Y,
} from './CanvasBaseGridView.fixtures'
import {
  mockGlideDataGrid,
  rows,
  columns,
  foreignKey,
  installGlideDataGridStub,
} from './test-helpers'

type ForeignKeyGridProps = {
  onCellEdited: (
    cell: readonly [number, number],
    value: { kind: GridCellKind; data: string; copyData?: string }
  ) => void
  onDelete: (selection: {
    current?: { range: { x: number; y: number; width: number; height: number }; rangeStack: [] }
    rows: Iterable<number>
    columns: Iterable<number>
  }) => boolean
  onPaste: (target: readonly [number, number], values: readonly (readonly string[])[]) => boolean
  onVisibleRegionChanged: (
    range: { x: number; y: number; width: number; height: number },
    tx: number,
    ty: number
  ) => void
  onCellClicked: (
    cell: readonly [number, number],
    event: {
      bounds?: { x: number; y: number; width: number; height: number }
      localEventX?: number
      preventDefault?: () => void
    }
  ) => void
  onSelectionChange: (selection: { rows: Iterable<number> }) => void
}

function renderForeignKeyGrid() {
  const callbacks = {
    onCellValueChange: vi.fn(),
    onRowsChange: vi.fn(),
    onCellClipboardEdit: vi.fn(),
    onScrollCellChange: vi.fn(),
    onFkCellAction: vi.fn(),
    onRowMarkersChange: vi.fn(),
  }
  render(
    <CanvasBaseGridView
      rows={rows}
      columns={[{ ...columns[0], foreignKey: foreignKey }]}
      editState={null}
      {...callbacks}
    />
  )
  return { callbacks: callbacks, props: lastGridProps<ForeignKeyGridProps>(mockGlideDataGrid) }
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('commits an emptied cell edit as NULL through the value and row callbacks', () => {
    const grid = renderForeignKeyGrid()

    act(() => {
      grid.props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: '', copyData: 'NULL' })
    })
    expect(grid.callbacks.onCellValueChange).toHaveBeenCalledWith(0, 'name', null)
    expect(grid.callbacks.onRowsChange).toHaveBeenCalledWith([{ ...rows[0], name: null }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('clears the selected cell on delete without letting Glide delete it', () => {
    const grid = renderForeignKeyGrid()

    let deleteResult = false
    act(() => {
      deleteResult = grid.props.onDelete({
        current: { range: { x: 0, y: 0, width: 1, height: 1 }, rangeStack: [] },
        rows: [],
        columns: [],
      })
    })
    expect(deleteResult).toBe(false)
    expect(grid.callbacks.onCellValueChange).toHaveBeenLastCalledWith(0, 'name', '')
  })

  it('rejects pastes into a read-only column and outside the grid', async () => {
    const grid = renderForeignKeyGrid()

    // The only column is read-only here: a paste has no target cell.
    let pasteAccepted = true
    await act(async () => {
      pasteAccepted = grid.props.onPaste([0, 0], [['pasted']])
    })
    expect(pasteAccepted).toBe(false)
    expect(grid.callbacks.onCellClipboardEdit).not.toHaveBeenCalled()
    let pasteIgnored = true
    act(() => {
      pasteIgnored = grid.props.onPaste(OUT_OF_RANGE_PASTE_TARGET, [['ignored']])
    })
    expect(pasteIgnored).toBe(false)
  })

  it('reports the scrolled cell when the visible region changes', () => {
    const grid = renderForeignKeyGrid()

    act(() => {
      grid.props.onVisibleRegionChanged(SCROLLED_REGION, SCROLL_TRANSLATE_X, SCROLL_TRANSLATE_Y)
    })
    expect(grid.callbacks.onScrollCellChange).toHaveBeenCalledWith(
      SCROLLED_REGION.y,
      SCROLLED_REGION.x
    )
  })

  it('opens the foreign-key action from a right-edge click and keeps the editor closed', async () => {
    const grid = renderForeignKeyGrid()

    const preventDefault = vi.fn()
    act(() =>
      grid.props.onCellClicked([0, 0], {
        bounds: { x: 0, y: 0, width: 100, height: 20 },
        localEventX: 90,
        preventDefault: preventDefault,
      })
    )
    // Suppresses Glide's second-click activation so the overlay editor stays closed.
    expect(preventDefault).toHaveBeenCalled()
    await waitFor(() =>
      expect(grid.callbacks.onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'grid-pointer',
      })
    )
  })

  it('reports row-marker selection through the row markers callback', () => {
    const grid = renderForeignKeyGrid()

    act(() => {
      grid.props.onSelectionChange({ rows: [0] })
    })
    expect(grid.callbacks.onRowMarkersChange).toHaveBeenCalledWith(rows)
  })

  it('keeps no-op editor commits out of the value change path while preserving cleanup', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[{ ...columns[0], editable: true }]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'alpha' },
          originalValues: { name: 'alpha' },
        }}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )

    const props = lastGridProps<{
      onCellActivated: (cell: readonly [number, number]) => void
      onCellEdited: (
        cell: readonly [number, number],
        value: { kind: GridCellKind; data: string; copyData?: string }
      ) => void
    }>(mockGlideDataGrid)

    props.onCellActivated([0, 0])
    props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: 'alpha', copyData: 'alpha' })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith(rows, {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('captures the editor baseline before live row previews mutate the rendered row', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const { rerender } = render(
      <CanvasBaseGridView
        rows={rows}
        columns={[{ ...columns[0], editable: true }]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'alpha' },
          originalValues: { name: 'alpha' },
        }}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )

    const initialProps = lastGridProps<{
      onCellActivated: (cell: readonly [number, number]) => void
    }>(mockGlideDataGrid)
    initialProps.onCellActivated([0, 0])

    rerender(
      <CanvasBaseGridView
        rows={[{ id: 1, name: 'preview', info: 'SELECT 1' }]}
        columns={[{ ...columns[0], editable: true }]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'alpha' },
          originalValues: { name: 'alpha' },
        }}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )

    const updatedProps = lastGridProps<{
      onCellEdited: (
        cell: readonly [number, number],
        value: { kind: GridCellKind; data: string; copyData?: string }
      ) => void
    }>(mockGlideDataGrid)
    updatedProps.onCellEdited([0, 0], { kind: GridCellKind.Text, data: 'alpha', copyData: 'alpha' })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith([{ id: 1, name: 'preview', info: 'SELECT 1' }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('propagates genuine editor commits through the value and row change paths', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[{ ...columns[0], editable: true }]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'alpha' },
          originalValues: { name: 'alpha' },
        }}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )

    const props = lastGridProps<{
      onCellActivated: (cell: readonly [number, number]) => void
      onCellEdited: (
        cell: readonly [number, number],
        value: { kind: GridCellKind; data: string; copyData?: string }
      ) => void
    }>(mockGlideDataGrid)

    props.onCellActivated([0, 0])
    props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: 'beta', copyData: 'beta' })

    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', 'beta')
    expect(onRowsChange).toHaveBeenCalledWith([{ ...rows[0], name: 'beta' }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('leaves an already dirty cell dirty when reopened and closed without further changes', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const dirtyRows = [{ id: 1, name: 'dirty', info: 'SELECT 1' }]

    render(
      <CanvasBaseGridView
        rows={dirtyRows}
        columns={[{ ...columns[0], editable: true }]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'dirty' },
          originalValues: { name: 'alpha' },
        }}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )

    const props = lastGridProps<{
      onCellActivated: (cell: readonly [number, number]) => void
      onCellEdited: (
        cell: readonly [number, number],
        value: { kind: GridCellKind; data: string; copyData?: string }
      ) => void
    }>(mockGlideDataGrid)

    props.onCellActivated([0, 0])
    props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: 'dirty', copyData: 'dirty' })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith(dirtyRows, {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })
})
