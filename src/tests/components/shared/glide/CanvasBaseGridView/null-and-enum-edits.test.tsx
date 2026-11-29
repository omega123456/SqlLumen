import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { makeTableColumnMeta } from '../../../../helpers/column-meta-fixtures'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import { mockGlideDataGrid, rows, columns, installGlideDataGridStub } from './test-helpers'

type NullCellGridProps = {
  getCellContent: (cell: readonly [number, number]) => {
    displayData?: string
    readonly?: boolean
    allowOverlay?: boolean
    glideEditorData?: unknown
  }
  provideEditor: (cell: unknown) => unknown
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('keeps editable NULL cells in the editable path while preserving NULL styling', () => {
    const nullableRows = [{ id: 1, name: null, info: 'SELECT 1' }]
    render(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[{ ...columns[0], editable: true, isNullable: true }]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => {
        kind: GridCellKind
        displayData?: string
        data?: string
        copyData?: string
        readonly?: boolean
        allowOverlay?: boolean
        themeOverride?: unknown
        glideEditorData?: { row: unknown; columnKey: string; isNullable: boolean }
      }
      provideEditor: (cell: unknown) => unknown
    }>(mockGlideDataGrid)
    const cell = props.getCellContent([0, 0])

    expect(cell).toMatchObject({
      kind: GridCellKind.Text,
      displayData: 'NULL',
      data: '',
      copyData: 'NULL',
      readonly: false,
      allowOverlay: true,
      glideEditorData: { row: nullableRows[0], columnKey: 'name', isNullable: true },
    })
    expect(cell.themeOverride).toBeDefined()
    expect(props.provideEditor(cell)).toMatchObject({ editor: expect.any(Function) })
  })

  it('keeps read-only and binary NULL cells non-editable', () => {
    const nullableRows = [{ id: 1, name: null, info: 'SELECT 1' }]
    const { rerender } = render(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[{ ...columns[0], editable: false, isNullable: true }]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )

    let props = lastGridProps<NullCellGridProps>(mockGlideDataGrid)
    let cell = props.getCellContent([0, 0])
    expect(cell).toMatchObject({ displayData: 'NULL', readonly: true, allowOverlay: false })
    expect(cell.glideEditorData).toBeUndefined()
    expect(props.provideEditor(cell)).toBeUndefined()

    rerender(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[{ ...columns[0], editable: true, isNullable: true, isBinary: true }]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )
    props = lastGridProps<typeof props>(mockGlideDataGrid)
    cell = props.getCellContent([0, 0])
    expect(cell).toMatchObject({ displayData: 'NULL', readonly: true, allowOverlay: false })
    expect(cell.glideEditorData).toBeUndefined()
    expect(props.provideEditor(cell)).toBeUndefined()
  })

  it('labels a generated NULL cell on a new row as generated on save', () => {
    const nullableRows = [{ id: 1, name: null, info: 'SELECT 1' }]
    const generatedColumn = {
      ...columns[0],
      editable: false,
      isNullable: true,
      tableColumnMeta: makeTableColumnMeta({ name: 'name', isGenerated: true }),
    }
    const { rerender } = render(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[generatedColumn]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
        getRowClass={() => 'grid-editing-row grid-new-row'}
      />
    )
    let props = lastGridProps<NullCellGridProps>(mockGlideDataGrid)
    expect(props.getCellContent([0, 0])).toMatchObject({
      displayData: 'Generated on save',
      copyData: '',
      readonly: true,
    })

    rerender(
      <CanvasBaseGridView
        rows={nullableRows}
        columns={[generatedColumn]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['name'])}
      />
    )
    props = lastGridProps<typeof props>(mockGlideDataGrid)
    expect(props.getCellContent([0, 0])).toMatchObject({ displayData: 'NULL' })
  })

  it('commits dropdown enum edits through value and row change callbacks', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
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
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )
    const props = lastGridProps<{
      onCellEdited: (cell: readonly [number, number], value: unknown) => void
    }>(mockGlideDataGrid)
    props.onCellEdited([0, 0], {
      kind: GridCellKind.Custom,
      data: { kind: 'dropdown-cell', value: 'beta', allowedValues: ['alpha', 'beta'] },
      copyData: 'beta',
      allowOverlay: true,
      readonly: false,
    })
    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', 'beta')
    expect(onRowsChange).toHaveBeenCalledWith([{ ...rows[0], name: 'beta' }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('commits nullable enum NULL dropdown selections as null', () => {
    const onCellValueChange = vi.fn()
    const onRowsChange = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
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
        onCellValueChange={onCellValueChange}
        onRowsChange={onRowsChange}
      />
    )
    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => {
        data?: { allowedValues?: Array<{ value: string; label: string } | string> }
      }
      onCellEdited: (cell: readonly [number, number], value: unknown) => void
    }>(mockGlideDataGrid)
    const renderedCell = props.getCellContent([0, 0])
    const nullOption = renderedCell.data?.allowedValues?.[0]
    const nullSentinel = typeof nullOption === 'object' ? nullOption.value : ''

    props.onCellEdited([0, 0], {
      kind: GridCellKind.Custom,
      data: {
        kind: 'dropdown-cell',
        value: nullSentinel,
        allowedValues: renderedCell.data?.allowedValues,
      },
      copyData: 'NULL',
      allowOverlay: true,
      readonly: false,
    })

    expect(onCellValueChange).toHaveBeenCalledWith(0, 'name', null)
    expect(onRowsChange).toHaveBeenCalledWith([{ ...rows[0], name: null }], {
      indexes: [0],
      column: expect.objectContaining({ key: 'name' }),
    })
  })

  it('uses enum delete fallbacks for nullable and non-nullable enum columns', () => {
    const onCellValueChange = vi.fn()
    const { rerender } = render(
      <CanvasBaseGridView
        rows={rows}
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
        onCellValueChange={onCellValueChange}
      />
    )
    let props = lastGridProps<{
      onDelete: (selection: {
        current: { range: { x: number; y: number; width: number; height: number }; rangeStack: [] }
        rows: []
        columns: []
      }) => boolean
    }>(mockGlideDataGrid)
    props.onDelete({
      current: { range: { x: 0, y: 0, width: 1, height: 1 }, rangeStack: [] },
      rows: [],
      columns: [],
    })
    expect(onCellValueChange).toHaveBeenLastCalledWith(0, 'name', null)

    rerender(
      <CanvasBaseGridView
        rows={rows}
        columns={[
          {
            ...columns[0],
            editable: true,
            isNullable: false,
            editorType: 'enum' as const,
            enumValues: ['alpha', 'beta'],
          },
        ]}
        editState={null}
        onCellValueChange={onCellValueChange}
      />
    )
    props = lastGridProps<typeof props>(mockGlideDataGrid)
    props.onDelete({
      current: { range: { x: 0, y: 0, width: 1, height: 1 }, rangeStack: [] },
      rows: [],
      columns: [],
    })
    expect(onCellValueChange).toHaveBeenLastCalledWith(0, 'name', 'alpha')
  })

  it('suppresses paste edits for enum cells', () => {
    const onCellClipboardEdit = vi.fn()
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
        onCellClipboardEdit={onCellClipboardEdit}
      />
    )

    const props = lastGridProps<{
      onPaste: (
        target: readonly [number, number],
        values: readonly (readonly string[])[]
      ) => boolean
    }>(mockGlideDataGrid)

    expect(props.onPaste([0, 0], [['beta']])).toBe(false)
    expect(onCellClipboardEdit).not.toHaveBeenCalled()
  })
})
