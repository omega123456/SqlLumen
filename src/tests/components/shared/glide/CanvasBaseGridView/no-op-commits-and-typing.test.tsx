import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, waitFor } from '@testing-library/react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  mockGlideDataGrid,
  mockSelectCell,
  rows,
  columns,
  installGlideDataGridStub,
} from './test-helpers'

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('keeps unchanged NULL edits out of the dirty path while preserving cleanup', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const nullableRows = [{ id: 1, name: null, info: 'SELECT 1' }]

    render(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[{ ...columns[0], editable: true, isNullable: true }]}
        editState={{ rowKey: '1', currentValues: { name: null }, originalValues: { name: null } }}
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
    props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: '', copyData: 'NULL' })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith(nullableRows, {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('keeps numeric no-op editor commits out of the dirty path after string normalization', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const numericRows = [{ id: 1, name: 1, info: 'SELECT 1' }]

    render(
      <CanvasBaseGridView
        rows={numericRows}
        columns={[{ ...columns[0], editable: true, dataType: 'INT' }]}
        editState={{ rowKey: '1', currentValues: { name: 1 }, originalValues: { name: 1 } }}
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
    props.onCellEdited([0, 0], { kind: GridCellKind.Text, data: '1', copyData: '1' })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith(numericRows, {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('keeps unchanged multi-select commits out of the dirty path', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const multiSelectRows = [{ id: 1, name: 'alpha,beta', info: 'SELECT 1' }]

    render(
      <CanvasBaseGridView
        rows={multiSelectRows}
        columns={[
          {
            ...columns[0],
            editable: true,
            editorType: 'set' as const,
            setValues: ['alpha', 'beta', 'gamma'],
          },
        ]}
        editState={{
          rowKey: '1',
          currentValues: { name: 'alpha,beta' },
          originalValues: { name: 'alpha,beta' },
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
        value: {
          kind: GridCellKind
          data: { kind: 'multi-select-cell'; values: string[] }
        }
      ) => void
    }>(mockGlideDataGrid)

    props.onCellActivated([0, 0])
    props.onCellEdited([0, 0], {
      kind: GridCellKind.Custom,
      data: { kind: 'multi-select-cell', values: ['alpha', 'beta'] },
    })

    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(onRowsChange).toHaveBeenCalledWith(multiSelectRows, {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('propagates changed multi-select commits through the dirty path', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    const multiSelectRows = [{ id: 1, name: 'alpha', info: 'SELECT 1' }]

    render(
      <CanvasBaseGridView
        rows={multiSelectRows}
        columns={[
          {
            ...columns[0],
            editable: true,
            editorType: 'set' as const,
            setValues: ['alpha', 'beta', 'gamma'],
          },
        ]}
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
        value: {
          kind: GridCellKind
          data: { kind: 'multi-select-cell'; values: string[] }
        }
      ) => void
    }>(mockGlideDataGrid)

    props.onCellActivated([0, 0])
    props.onCellEdited([0, 0], {
      kind: GridCellKind.Custom,
      data: { kind: 'multi-select-cell', values: ['alpha', 'beta'] },
    })

    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', 'alpha,beta')
    expect(onRowsChange).toHaveBeenCalledWith([{ ...multiSelectRows[0], name: 'alpha,beta' }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('typing into a selected editable cell seeds the first typed character before opening the editor', async () => {
    const onCellClickGuard = vi.fn().mockResolvedValue({
      proceed: true,
      targetRowIdx: 0,
      targetColIdx: 0,
      enableEditor: true,
    })
    const onCellValueChange = vi.fn()

    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[{ ...columns[0], editable: true }]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onCellClickGuard={onCellClickGuard}
        onCellValueChange={onCellValueChange}
      />
    )

    const props = lastGridProps<{
      onKeyDown: (event: {
        key: string
        preventDefault: () => void
        cancel?: () => void
        altKey?: boolean
        ctrlKey?: boolean
        metaKey?: boolean
      }) => void
    }>(mockGlideDataGrid)

    const preventDefault = vi.fn()
    const cancel = vi.fn()
    act(() =>
      props.onKeyDown({
        key: 'x',
        preventDefault: preventDefault,
        cancel: cancel,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
      })
    )

    await waitFor(() =>
      expect(onCellClickGuard).toHaveBeenCalledWith({
        rowIdx: 0,
        columnKey: 'name',
        rowData: rows[0],
        source: 'keyboard-typing',
      })
    )
    expect(onCellValueChange).not.toHaveBeenCalled()
    expect(mockSelectCell).toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      { shouldFocusCell: true, enableEditor: true }
    )
    expect(preventDefault).toHaveBeenCalled()
    expect(cancel).toHaveBeenCalled()
  })

  it('cancels typing activation on a selected enum cell without opening the editor', () => {
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[
          {
            ...columns[0],
            editable: true,
            editorType: 'enum' as const,
            enumValues: ['alpha', 'beta'],
          },
        ]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
      />
    )

    const props = lastGridProps<{
      onKeyDown: (event: {
        key: string
        preventDefault: () => void
        cancel?: () => void
        altKey?: boolean
        ctrlKey?: boolean
        metaKey?: boolean
      }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    const cancel = vi.fn()

    act(() =>
      props.onKeyDown({
        key: 'x',
        preventDefault: preventDefault,
        cancel: cancel,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
      })
    )

    expect(preventDefault).toHaveBeenCalled()
    expect(cancel).toHaveBeenCalled()
    expect(mockSelectCell).not.toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      expect.objectContaining({ enableEditor: true })
    )
  })

  it('does not select or open read-only enum cells on double-click', () => {
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[
          {
            ...columns[0],
            editable: false,
            editorType: 'enum' as const,
            enumValues: ['alpha', 'beta'],
          },
        ]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )

    const props = lastGridProps<{
      onCellDoubleClicked: (cell: readonly [number, number]) => void
    }>(mockGlideDataGrid)

    act(() => props.onCellDoubleClicked([0, 0]))

    expect(mockSelectCell).not.toHaveBeenCalled()
  })
})
