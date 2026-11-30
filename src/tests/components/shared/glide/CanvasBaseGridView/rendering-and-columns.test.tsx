import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { CanvasBaseGridView } from '../../../../../components/shared/glide/CanvasBaseGridView'
import { lastGridProps } from '../../../../helpers/component-stub-utils'
import {
  AUTO_SIZED_COLUMN_WIDTH,
  FOREIGN_KEY_CELL_RECT,
  FOREIGN_KEY_TEXT_CLIP_RECT_ARGS,
  HEADER_DRAW_RECT,
  HEADER_DRAW_THEME,
  HEADER_TITLE_TEXT_POSITION,
  MISSING_COLUMN_INDEX,
  MULTILINE_EDITOR_TARGET,
  RESIZED_COLUMN_WIDTH,
  SEARCH_HIGHLIGHT_CELL_RECT,
  SEARCH_HIGHLIGHT_FILL_RECT_ARGS,
} from './CanvasBaseGridView.fixtures'
import {
  mockGlideDataGrid,
  rows,
  columns,
  installGlideDataGridStub,
  mockCanvasContext,
} from './test-helpers'
import type { TestEditorProps } from './test-helpers'

type HeaderDrawingGridProps = {
  drawHeader: (
    args: {
      columnIndex: number
      column: { title: string }
      ctx: CanvasRenderingContext2D
      rect: { x: number; y: number; width: number; height: number }
      theme: {
        bgSearchResult: string
        textHeaderSelected: string
        textHeader: string
        headerFontStyle: string
        fontFamily: string
        cellHorizontalPadding: number
      }
    },
    drawContent: () => void
  ) => void
}

beforeEach(() => {
  installGlideDataGridStub()
})

describe('CanvasBaseGridView', () => {
  it('renders rows and columns through GlideDataGrid', () => {
    render(
      <CanvasBaseGridView rows={rows} columns={columns} editState={null} testId="canvas-grid" />
    )
    expect(screen.getByTestId('canvas-grid')).toBeInTheDocument()
    const props = lastGridProps<{
      rows: unknown[]
      columns: Array<{ title: string }>
    }>(mockGlideDataGrid)
    expect(props.rows).toBe(rows)
    expect(props.columns.map((column) => column.title)).toEqual(['Name'])
  })

  it('only renders the info column when explicitly enabled', () => {
    render(
      <CanvasBaseGridView rows={rows} columns={columns} editState={null} showInfoColumn={true} />
    )
    const props = lastGridProps<{ columns: Array<{ title: string }> }>(mockGlideDataGrid)
    expect(props.columns.map((column) => column.title)).toEqual(['Name', 'Info'])
  })

  it('adapts column resize callbacks to column keys', () => {
    const onColumnResize = vi.fn()
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        onColumnResize={onColumnResize}
      />
    )
    const props = lastGridProps<{
      onColumnResize: (columnIndex: number, width: number) => void
    }>(mockGlideDataGrid)
    props.onColumnResize(0, RESIZED_COLUMN_WIDTH)
    expect(onColumnResize).toHaveBeenCalledWith('name', RESIZED_COLUMN_WIDTH)
  })

  it('keeps columns resizable when no consumer resize callback is supplied', () => {
    render(<CanvasBaseGridView rows={rows} columns={columns} editState={null} />)
    const initialProps = lastGridProps<{
      columns: Array<{ width: number }>
      onColumnResize: (columnIndex: number, width: number) => void
    }>(mockGlideDataGrid)

    expect(initialProps.columns[0].width).not.toBe(RESIZED_COLUMN_WIDTH)

    act(() => initialProps.onColumnResize(0, RESIZED_COLUMN_WIDTH))

    const updatedProps = lastGridProps<{
      columns: Array<{ width: number }>
    }>(mockGlideDataGrid)
    expect(updatedProps.columns[0].width).toBe(RESIZED_COLUMN_WIDTH)
  })

  it('provides the multiline Glide editor for editable long-text columns', () => {
    render(
      <CanvasBaseGridView
        rows={[{ id: 1, notes: 'hello world' }]}
        columns={[
          {
            key: 'notes',
            displayName: 'Notes',
            dataType: 'LONGTEXT',
            editable: true,
            isBinary: false,
            isNullable: true,
            isPrimaryKey: false,
            isUniqueKey: false,
          },
        ]}
        editState={null}
        isEditMode={true}
        editableColumnKeys={new Set(['notes'])}
      />
    )

    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => unknown
      provideEditor: (cell: unknown) => { editor?: ComponentType<TestEditorProps> } | undefined
    }>(mockGlideDataGrid)

    const editorConfig = props.provideEditor(props.getCellContent([0, 0]))
    const Editor = editorConfig?.editor

    expect(Editor).toBeDefined()
    if (!Editor) throw new Error('Expected textarea editor')

    render(
      <Editor
        target={MULTILINE_EDITOR_TARGET}
        value={props.getCellContent([0, 0])}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByTestId('glide-textarea-editor')).toBeInTheDocument()
  })

  it('uses auto-size config to compute initial column width', () => {
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        autoSizeConfig={{ enabled: true, computeWidth: () => AUTO_SIZED_COLUMN_WIDTH }}
      />
    )
    const props = lastGridProps<{ columns: Array<{ width: number }> }>(mockGlideDataGrid)
    expect(props.columns[0].width).toBe(AUTO_SIZED_COLUMN_WIDTH)
  })

  it('passes row marker configuration', () => {
    render(
      <CanvasBaseGridView rows={rows} columns={columns} editState={null} rowMarkers="checkbox" />
    )
    const props = lastGridProps<{ rowMarkers: string }>(mockGlideDataGrid)
    expect(props.rowMarkers).toBe('checkbox')
  })

  it('clips info-cell text before drawing the info affordance', () => {
    render(
      <CanvasBaseGridView rows={rows} columns={columns} editState={null} showInfoColumn={true} />
    )

    const props = lastGridProps<{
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
    }>(mockGlideDataGrid)
    const canvasContext = mockCanvasContext()
    const drawContent = vi.fn()

    props.drawCell(
      {
        row: 0,
        col: 1,
        ctx: canvasContext,
        rect: FOREIGN_KEY_CELL_RECT,
        theme: { linkColor: 'link', bgBubbleSelected: 'selected', accentColor: 'accent' },
      },
      drawContent
    )

    expect(canvasContext.save).toHaveBeenCalled()
    expect(canvasContext.rect).toHaveBeenCalledWith(...FOREIGN_KEY_TEXT_CLIP_RECT_ARGS)
    expect(canvasContext.clip).toHaveBeenCalled()
    expect(drawContent).toHaveBeenCalled()
  })

  it('passes highlighted column through cell content building', () => {
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        highlightColumnKey="name"
      />
    )
    const props = lastGridProps<{
      getCellContent: (cell: readonly [number, number]) => {
        kind: GridCellKind
        displayData?: string
      }
      drawCell: (
        args: {
          row: number
          col: number
          ctx: CanvasRenderingContext2D
          rect: { x: number; y: number; width: number; height: number }
          theme: {
            bgSearchResult: string
            bgBubbleSelected: string
            accentColor: string
            linkColor: string
          }
        },
        drawContent: () => void
      ) => void
    }>(mockGlideDataGrid)
    expect(props.getCellContent([0, 0])).toMatchObject({
      kind: GridCellKind.Text,
      displayData: 'alpha',
    })
    const canvasContext = mockCanvasContext()
    props.drawCell(
      {
        row: 0,
        col: 0,
        ctx: canvasContext,
        rect: SEARCH_HIGHLIGHT_CELL_RECT,
        theme: {
          bgSearchResult: 'highlight',
          bgBubbleSelected: 'selected',
          accentColor: 'accent',
          linkColor: 'link',
        },
      },
      vi.fn()
    )
    expect(canvasContext.fillRect).toHaveBeenCalledWith(...SEARCH_HIGHLIGHT_FILL_RECT_ARGS)
  })

  it('draws headers for known and unknown columns', () => {
    render(
      <CanvasBaseGridView
        rows={rows}
        columns={columns}
        editState={null}
        sortColumn="name"
        sortDirection="ASC"
        highlightColumnKey="name"
      />
    )
    const props = lastGridProps<HeaderDrawingGridProps>(mockGlideDataGrid)
    const canvasContext = mockCanvasContext()
    const fallbackDraw = vi.fn()

    props.drawHeader(
      {
        columnIndex: 0,
        column: { title: 'Name' },
        ctx: canvasContext,
        rect: HEADER_DRAW_RECT,
        theme: HEADER_DRAW_THEME,
      },
      fallbackDraw
    )
    expect(canvasContext.fillText).toHaveBeenCalledWith('Name', ...HEADER_TITLE_TEXT_POSITION)
    expect(fallbackDraw).not.toHaveBeenCalled()

    props.drawHeader(
      {
        columnIndex: MISSING_COLUMN_INDEX,
        column: { title: 'Missing' },
        ctx: canvasContext,
        rect: HEADER_DRAW_RECT,
        theme: HEADER_DRAW_THEME,
      },
      fallbackDraw
    )
    expect(fallbackDraw).toHaveBeenCalled()
  })
})
