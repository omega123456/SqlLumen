import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  mockGlideDataGrid,
  rows,
  columns,
  foreignKey,
  installGlideDataGridStub,
} from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('uses the internal grid selection for F4 when the parent selected cell prop has not updated yet', async () => {
    const onFkCellAction = vi.fn()
    const fkColumns = [{ ...columns[0], foreignKey }]

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={fkColumns}
        editState={null}
        onFkCellAction={onFkCellAction}
      />
    )

    const props = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void }) => void
      onSelectionChange: (selection: {
        rows: Iterable<number>
        current?: { cell: readonly [number, number]; range: unknown; rangeStack: [] }
      }) => void
    }>(mockGlideDataGrid)

    act(() =>
      props.onSelectionChange({
        rows: [],
        current: {
          cell: [0, 0],
          range: { x: 0, y: 0, width: 1, height: 1 },
          rangeStack: [],
        },
      })
    )

    const updatedProps = lastGridProps<{
      onKeyDown: (event: { key: string; preventDefault: () => void }) => void
    }>(mockGlideDataGrid)

    const preventDefault = vi.fn()
    act(() => updatedProps.onKeyDown({ key: 'F4', preventDefault: preventDefault }))

    await waitFor(() =>
      expect(onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'keyboard',
      })
    )
    expect(preventDefault).toHaveBeenCalled()
  })

  it('supports document-level F4 handling when grid selection exists', async () => {
    const onFkCellAction = vi.fn()
    const fkColumns = [{ ...columns[0], foreignKey }]

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={fkColumns}
        editState={null}
        onFkCellAction={onFkCellAction}
      />
    )

    const props = lastGridProps<{
      onSelectionChange: (selection: {
        rows: Iterable<number>
        current?: { cell: readonly [number, number]; range: unknown; rangeStack: [] }
      }) => void
    }>(mockGlideDataGrid)

    act(() =>
      props.onSelectionChange({
        rows: [],
        current: {
          cell: [0, 0],
          range: { x: 0, y: 0, width: 1, height: 1 },
          rangeStack: [],
        },
      })
    )

    const event = new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true })
    act(() => {
      document.dispatchEvent(event)
    })

    await waitFor(() =>
      expect(onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'keyboard',
      })
    )
  })

  it('falls back to the last clicked FK cell for F4 before async selection settles', async () => {
    const onFkCellAction = vi.fn()
    const onCellClickGuard = vi.fn(
      () =>
        new Promise<never>(() => {
          // Intentionally unresolved to simulate async guard delay.
        })
    )
    const fkColumns = [{ ...columns[0], foreignKey }]

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={fkColumns}
        editState={null}
        onFkCellAction={onFkCellAction}
        onCellClickGuard={onCellClickGuard}
      />
    )

    const props = lastGridProps<{
      onCellClicked: (cell: readonly [number, number], event: unknown) => void
    }>(mockGlideDataGrid)

    act(() => {
      props.onCellClicked([0, 0], {})
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'F4', bubbles: true, cancelable: true })
      )
    })

    await waitFor(() =>
      expect(onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'keyboard',
      })
    )
  })

  it('opens FK lookup from the ellipsis without invoking the regular click guard', async () => {
    const onCellClickGuard = vi.fn()
    const onFkCellAction = vi.fn().mockResolvedValue(undefined)
    const fkColumns = [{ ...columns[0], foreignKey }]

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={fkColumns}
        editState={null}
        onCellClickGuard={onCellClickGuard}
        onFkCellAction={onFkCellAction}
      />
    )

    const props = lastGridProps<{
      onCellClicked: (
        cell: readonly [number, number],
        event: {
          bounds?: { x: number; y: number; width: number; height: number }
          localEventX?: number
          preventDefault: () => void
        }
      ) => void
    }>(mockGlideDataGrid)

    act(() =>
      props.onCellClicked([0, 0], {
        bounds: { x: 0, y: 0, width: 100, height: 20 },
        localEventX: 90,
        preventDefault: vi.fn(),
      })
    )

    await waitFor(() =>
      expect(onFkCellAction).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'grid-pointer',
      })
    )
    expect(onCellClickGuard).not.toHaveBeenCalled()
  })
})
