import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { DropdownCell, MultiSelectCell } from '@glideapps/glide-data-grid-cells'
import {
  ASCII_CONTROL_CHAR_COUNT,
  ENUM_CELL_RECT,
  ENUM_RIGHT_EDGE_CLICK_X,
  OUT_OF_BOUNDS_COLUMN_CELL,
} from './CanvasBaseGridView.fixtures'
import {
  mockGlideDataGrid,
  mockSelectCell,
  rows,
  columns,
  foreignKey,
  installGlideDataGridStub,
  mockCanvasContext,
} from './test-helpers'

type EnumForeignKeyGridProps = {
  drawCell: (
    args: {
      row: number
      col: number
      ctx: CanvasRenderingContext2D
      rect: { x: number; y: number; width: number; height: number }
      theme: { linkColor: string; bgBubbleSelected: string; accentColor: string }
    },
    drawContent: () => void
  ) => void
  onCellClicked: (
    cell: readonly [number, number],
    event: {
      bounds?: { x: number; y: number; width: number; height: number }
      localEventX?: number
    }
  ) => void
  onKeyDown: (event: { key: string; preventDefault: () => void; cancel?: () => void }) => void
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('produces enum cells as official dropdown custom cells', () => {
    const editableColumns = [
      { ...columns[0], editable: true, editorType: 'enum' as const, enumValues: ['alpha', 'beta'] },
    ]
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={editableColumns}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        selectedCellPosition={OUT_OF_BOUNDS_COLUMN_CELL}
      />
    )
    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => unknown
      customRenderers: unknown[]
      provideEditor: (cell: unknown) => unknown
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])
    expect(props.customRenderers).toEqual([DropdownCell, MultiSelectCell])
    expect(cell).toMatchObject({
      kind: GridCellKind.Custom,
      readonly: false,
      copyData: 'alpha',
      data: { kind: 'dropdown-cell', value: 'alpha', allowedValues: ['alpha', 'beta'] },
    })
    expect(props.provideEditor(cell)).toBeUndefined()
  })

  it('does not set enum dropdown activation override for read-only enum cells', () => {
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
        editableColumnKeys={new Set<string>()}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => { activationBehaviorOverride?: unknown }
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])
    expect(cell.activationBehaviorOverride).toBeUndefined()
  })

  it('uses a labeled NULL option for nullable enum dropdown cells', () => {
    const nullableRows = [{ id: 1, name: null, info: 'SELECT 1' }]
    render(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[
          {
            ...columns[0],
            editable: true,
            isNullable: true,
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
      getCellContent: (cell: readonly [number, number]) => {
        copyData?: string
        data?: {
          value?: string | null
          allowedValues?: Array<string | { value: string; label: string }>
        }
      }
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])
    const nullOption = cell.data?.allowedValues?.[0]
    expect(nullOption).toEqual({ value: expect.any(String), label: 'NULL' })
    expect(cell.data?.value).toBe(typeof nullOption === 'object' ? nullOption.value : undefined)
    expect(cell.copyData).toBe('NULL')
  })

  it('derives a nullable enum sentinel that does not collide with enum values', () => {
    const enumValues = Array.from({ length: ASCII_CONTROL_CHAR_COUNT }, (_, index) =>
      String.fromCharCode(index)
    )
    render(
      <CanvasBaseGridView
        rows={[{ id: 1, name: null, info: 'SELECT 1' }]}
        columns={[
          {
            ...columns[0],
            editable: true,
            isNullable: true,
            editorType: 'enum' as const,
            enumValues: enumValues,
          },
        ]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => {
        data?: { allowedValues?: Array<string | { value: string; label: string }> }
      }
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])
    const nullOption = cell.data?.allowedValues?.[0]
    expect(nullOption).toEqual({ value: '\0NULL0', label: 'NULL' })
  })

  it('suppresses FK editor behavior for enum cells even when FK metadata exists', () => {
    const editableColumns = [
      {
        ...columns[0],
        editable: true,
        editorType: 'enum' as const,
        enumValues: ['alpha', 'beta'],
        foreignKey: {
          columnName: 'name',
          referencedDatabase: 'app',
          referencedTable: 'items',
          referencedColumn: 'id',
          constraintName: 'fk_items_name',
        },
      },
    ]
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={editableColumns}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => unknown
      provideEditor: (cell: unknown) => unknown
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])
    expect(cell).toMatchObject({ kind: GridCellKind.Custom, data: { kind: 'dropdown-cell' } })
    expect(props.provideEditor(cell)).toBeUndefined()
  })

  it('suppresses FK draw, right-edge click, and F4 behavior for enum columns with FK metadata', async () => {
    const onFkCellAction = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={[
          {
            ...columns[0],
            editable: true,
            editorType: 'enum' as const,
            enumValues: ['alpha', 'beta'],
            foreignKey: foreignKey,
          },
        ]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        selectedCellPosition={{ rowIdx: 0, idx: 0 }}
        onFkCellAction={onFkCellAction}
      />
    )

    const props = lastGridProps<EnumForeignKeyGridProps>(mockGlideDataGrid)
    const canvasContext = mockCanvasContext()
    props.drawCell(
      {
        row: 0,
        col: 0,
        ctx: canvasContext,
        rect: ENUM_CELL_RECT,
        theme: { linkColor: 'link', bgBubbleSelected: 'selected', accentColor: 'accent' },
      },
      vi.fn()
    )
    expect(canvasContext.arc).not.toHaveBeenCalled()

    act(() =>
      props.onCellClicked([0, 0], {
        bounds: ENUM_CELL_RECT,
        localEventX: ENUM_RIGHT_EDGE_CLICK_X,
      })
    )
    props.onKeyDown({ key: 'F4', preventDefault: vi.fn(), cancel: vi.fn() })

    await Promise.resolve()
    expect(onFkCellAction).not.toHaveBeenCalled()
  })

  it('lets Glide open an editable enum dropdown when Glide activates the enum cell', async () => {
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
      onCellActivated: (cell: readonly [number, number]) => void
    }>(mockGlideDataGrid)
    act(() => props.onCellActivated([0, 0]))

    await Promise.resolve()
    expect(mockSelectCell).not.toHaveBeenCalled()
  })

  it('opens an editable enum dropdown when Enter is pressed on the selected enum cell', () => {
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
      onKeyDown: (event: { key: string; preventDefault: () => void; cancel?: () => void }) => void
    }>(mockGlideDataGrid)
    const preventDefault = vi.fn()
    const cancel = vi.fn()
    props.onKeyDown({ key: 'Enter', preventDefault: preventDefault, cancel: cancel })

    expect(preventDefault).toHaveBeenCalled()
    expect(cancel).toHaveBeenCalled()
    expect(mockSelectCell).toHaveBeenCalledWith(
      { rowIdx: 0, idx: 0 },
      { shouldFocusCell: true, enableEditor: true }
    )
  })
})
