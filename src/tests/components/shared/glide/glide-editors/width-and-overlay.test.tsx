import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { requireDefined } from '../../../../helpers/assertion-utils'
import {
  computeRequestedEditorWidth,
  wrapEditorAsGlideOverlay,
  type GlideEditableTextCell,
} from '../../../../../components/shared/glide/glide-editors'
import {
  CELL_WITHOUT_MARKERS,
  CELL_WITH_TWO_MARKERS,
  NARROW_CELL_WITH_ONE_MARKER,
  WIDE_CELL_WITH_ONE_MARKER,
} from './glide-editors.expected'

describe('computeRequestedEditorWidth', () => {
  function requestedWidthFor(cell: { cellWidth: number; markerCount: number }): number {
    return computeRequestedEditorWidth(cell.cellWidth, cell.markerCount)
  }

  it('keeps the cell width when no markers are present', () => {
    expect(requestedWidthFor(CELL_WITHOUT_MARKERS)).toBe(CELL_WITHOUT_MARKERS.requestedWidth)
  })

  it('expands width to preserve a 2/3 field and 1/3 marker split', () => {
    expect(requestedWidthFor(NARROW_CELL_WITH_ONE_MARKER)).toBe(
      NARROW_CELL_WITH_ONE_MARKER.requestedWidth
    )
    expect(requestedWidthFor(CELL_WITH_TWO_MARKERS)).toBe(CELL_WITH_TWO_MARKERS.requestedWidth)
  })

  it('does not shrink already-wide cells', () => {
    expect(requestedWidthFor(WIDE_CELL_WITH_ONE_MARKER)).toBe(
      WIDE_CELL_WITH_ONE_MARKER.requestedWidth
    )
  })
})

describe('wrapEditorAsGlideOverlay', () => {
  it('passes the first typed character to the editor without publishing a Glide value change', () => {
    const onChange = vi.fn()
    const Editor = wrapEditorAsGlideOverlay(
      ({ initialInputValue }) => (
        <input aria-label="wrapped editor" readOnly value={initialInputValue ?? ''} />
      ),
      { testId: 'test-editor' }
    )

    const value: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: 'alpha',
      displayData: 'alpha',
      copyData: 'alpha',
      allowOverlay: true,
      readonly: false,
      glideEditorData: {
        row: { name: 'alpha' },
        columnKey: 'name',
        isNullable: true,
        initialInputValue: 'x',
        selectAllOnFocus: false,
      },
    }

    render(
      <Editor
        target={{ x: 0, y: 0, width: 80, height: 32 }}
        value={value}
        onChange={onChange}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByLabelText('wrapped editor')).toHaveValue('x')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not overwrite a typed value with the first-character seed before blur commit', () => {
    let changeRow: ((nextValue: string) => void) | null = null
    let closeEditor: (() => void) | null = null
    const onFinishedEditing = vi.fn()
    const Editor = wrapEditorAsGlideOverlay(
      ({ row, column, onRowChange, onClose }) => {
        changeRow = (nextValue: string) => onRowChange({ ...row, [column.key]: nextValue })
        closeEditor = () => onClose(true, false)
        return <input aria-label="wrapped editor" readOnly value={String(row[column.key] ?? '')} />
      },
      { testId: 'test-editor' }
    )

    const buildValue = (): GlideEditableTextCell => ({
      kind: GridCellKind.Text,
      data: 'alpha',
      displayData: 'alpha',
      copyData: 'alpha',
      allowOverlay: true,
      readonly: false,
      glideEditorData: {
        row: { name: 'alpha' },
        columnKey: 'name',
        isNullable: true,
        initialInputValue: '1',
        selectAllOnFocus: false,
      },
    })

    const { rerender } = render(
      <Editor
        target={{ x: 0, y: 0, width: 80, height: 32 }}
        value={buildValue()}
        onChange={vi.fn()}
        onFinishedEditing={onFinishedEditing}
      />
    )

    requireDefined<(nextValue: string) => void>(changeRow, 'changeRow')('1234')
    rerender(
      <Editor
        target={{ x: 0, y: 0, width: 80, height: 32 }}
        value={buildValue()}
        onChange={vi.fn()}
        onFinishedEditing={onFinishedEditing}
      />
    )
    requireDefined<() => void>(closeEditor, 'closeEditor')()

    expect(onFinishedEditing).toHaveBeenCalledWith(
      expect.objectContaining({ data: '1234', displayData: '1234', copyData: '1234' }),
      undefined
    )
  })

  it('passes the data column key to wrapped editors when the display label differs', () => {
    let setNull: (() => void) | null = null
    const onChange = vi.fn()
    const Editor = wrapEditorAsGlideOverlay(
      ({ row, column, onRowChange }) => {
        setNull = () => onRowChange({ ...row, [column.key]: null })
        return <button onClick={setNull}>NULL</button>
      },
      { testId: 'test-editor' }
    )

    const value: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: '{"ok":true}',
      displayData: '{"ok":true}',
      copyData: '{"ok":true}',
      allowOverlay: true,
      readonly: false,
      glideEditorData: {
        row: { col_0: '{"ok":true}' },
        columnKey: 'col_0',
        columnLabel: 'profile',
        isNullable: true,
      },
    }

    render(
      <Editor
        target={{ x: 0, y: 0, width: 80, height: 32 }}
        value={value}
        onChange={onChange}
        onFinishedEditing={vi.fn()}
      />
    )

    requireDefined<() => void>(setNull, 'setNull')()

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ data: '', displayData: 'NULL', copyData: 'NULL' })
    )
  })

  it('writes overlay padding metadata when configured', () => {
    const Editor = wrapEditorAsGlideOverlay(() => null, {
      testId: 'test-editor',
      overlayExtraWidth: 0,
      reserveMarkerWidth: false,
    })

    const value: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: 'alpha',
      displayData: 'alpha',
      copyData: 'alpha',
      allowOverlay: true,
      readonly: false,
      glideEditorData: {
        row: { name: 'alpha' },
        columnKey: 'name',
        isNullable: true,
      },
    }

    const { getByTestId } = render(
      <Editor
        target={{ x: 0, y: 0, width: 80, height: 32 }}
        value={value}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(getByTestId('test-editor')).toHaveAttribute('data-sqllumen-editor-width', '80')
  })

  it('applies a minimum overlay width when configured', () => {
    const Editor = wrapEditorAsGlideOverlay(() => null, {
      testId: 'test-editor',
      overlayExtraWidth: 20,
      overlayMinWidth: 380,
      reserveMarkerWidth: false,
    })

    const value: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: '{"ok":true}',
      displayData: '{"ok":true}',
      copyData: '{"ok":true}',
      allowOverlay: true,
      readonly: false,
      glideEditorData: {
        row: { payload: '{"ok":true}' },
        columnKey: 'payload',
        isNullable: true,
      },
    }

    render(
      <Editor
        target={{ x: 0, y: 0, width: 120, height: 32 }}
        value={value}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByTestId('test-editor')).toHaveStyle({ width: '380px', maxWidth: '380px' })
    expect(screen.getByTestId('test-editor')).toHaveAttribute('data-sqllumen-editor-width', '400')
  })
})
