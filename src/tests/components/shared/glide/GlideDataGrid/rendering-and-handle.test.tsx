import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { GridCellKind, type GridCell } from '@glideapps/glide-data-grid'
import { GlideDataGrid } from '../../../../../components/shared/glide/GlideDataGrid'
import type { GridHandle } from '../../../../../components/shared/glide/glide-grid-types'
import { installGlideTestViewport, mountGlidePortal } from '../../../../helpers/glide-grid-harness'
import {
  cleanUpGlideDataGridTest,
  setStubbedHostSize,
  stubGlideDataGridEnvironment,
} from './test-helpers'
import {
  DEFAULT_HOST_SIZE,
  ZERO_HOST_SIZE,
  ID_COLUMNS,
  ID_NAME_ACTIVE_COLUMNS,
  SINGLE_ROW,
  TWO_ROWS,
} from './GlideDataGrid.fixtures'
import { OverlayEditorProbe } from './test-components'
import { FIRST_CELL, EDITABLE_TEXT_CELL } from './test-constants'

beforeEach(() => {
  stubGlideDataGridEnvironment()
})
afterEach(() => {
  cleanUpGlideDataGridTest()
})

describe('GlideDataGrid', () => {
  it('renders host container with column width and row marker data attributes', () => {
    render(
      <div style={DEFAULT_HOST_SIZE}>
        <GlideDataGrid
          columns={ID_COLUMNS}
          rows={TWO_ROWS}
          getCellContent={vi.fn()}
          data-testid="glide-host"
        />
      </div>
    )
    const host = screen.getByTestId('glide-host')
    expect(host).toBeInTheDocument()
    expect(host).toHaveAttribute('data-glide-column-width', '[80]')
    expect(host).toHaveAttribute('data-row-marker-width', '0')
    expect(host).toHaveAttribute('role', 'grid')
  })

  it('renders a placeholder when host size is zero', () => {
    setStubbedHostSize(ZERO_HOST_SIZE)
    render(
      <GlideDataGrid columns={[]} rows={[]} getCellContent={vi.fn()} data-testid="zero-grid" />
    )
    expect(screen.getByTestId('zero-grid-placeholder')).toBeInTheDocument()
  })

  it('emits column and row marker widths on the grid container', () => {
    render(
      <GlideDataGrid
        columns={ID_NAME_ACTIVE_COLUMNS}
        rows={[]}
        getCellContent={vi.fn()}
        rowMarkers="checkbox"
        data-testid="attribute-grid"
      />
    )

    const host = screen.getByTestId('attribute-grid')
    expect(host).toHaveAttribute('data-glide-column-width', '[80,160,96]')
    expect(host).toHaveAttribute('data-row-marker-width', '32')
  })

  it('accepts all interaction callback props without errors', () => {
    const onColumnResize = vi.fn()
    const onHeaderClicked = vi.fn()
    const onCellClicked = vi.fn()
    const onKeyDown = vi.fn()
    render(
      <div style={DEFAULT_HOST_SIZE}>
        <GlideDataGrid
          columns={ID_COLUMNS}
          rows={SINGLE_ROW}
          getCellContent={vi.fn()}
          onColumnResize={onColumnResize}
          onHeaderClicked={onHeaderClicked}
          onCellClicked={onCellClicked}
          onKeyDown={onKeyDown}
          data-testid="callback-grid"
        />
      </div>
    )
    expect(screen.getByTestId('callback-grid')).toBeInTheDocument()
    expect(onColumnResize).not.toHaveBeenCalled()
    expect(onHeaderClicked).not.toHaveBeenCalled()
    expect(onCellClicked).not.toHaveBeenCalled()
    expect(onKeyDown).not.toHaveBeenCalled()
  })

  it('exposes cell scrolling and element reference through the grid handle', async () => {
    const ref = createRef<GridHandle>()
    render(
      <GlideDataGrid
        ref={ref}
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={vi.fn()}
        data-testid="handle-grid"
      />
    )

    await waitFor(() => {
      expect(ref.current).not.toBeNull()
    })

    expect(ref.current?.scrollToCell).toBeTypeOf('function')
    expect(ref.current?.selectCell).toBeTypeOf('function')
    expect(ref.current?.element).toBe(screen.getByTestId('handle-grid'))
  })

  it('exposes selectCell through the grid handle that updates selection state', () => {
    vi.useFakeTimers()
    const ref = createRef<GridHandle>()
    const onSelectionChange = vi.fn()
    render(
      <GlideDataGrid
        ref={ref}
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={vi.fn()}
        onSelectionChange={onSelectionChange}
      />
    )

    act(() => {
      ref.current?.selectCell(
        { idx: 0, rowIdx: 0 },
        { enableEditor: false, shouldFocusCell: false }
      )
      vi.runAllTimers()
    })

    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({ current: expect.objectContaining({ cell: [0, 0] }) })
    )
    vi.useRealTimers()
  })

  it('focuses the selected cell and opens its editor only when the handle asks for them', async () => {
    installGlideTestViewport()
    mountGlidePortal()
    const gridHandle = createRef<GridHandle>()
    render(
      <GlideDataGrid
        ref={gridHandle}
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={() => EDITABLE_TEXT_CELL}
        provideEditor={() => ({ editor: OverlayEditorProbe })}
      />
    )

    act(() => {
      gridHandle.current?.selectCell(FIRST_CELL, { enableEditor: false, shouldFocusCell: true })
    })

    await waitFor(() => {
      expect(screen.getByRole('gridcell', { selected: true })).toHaveFocus()
    })
    expect(screen.queryByTestId('overlay-editor-probe')).not.toBeInTheDocument()

    act(() => {
      gridHandle.current?.selectCell(FIRST_CELL, { enableEditor: true, shouldFocusCell: false })
    })

    expect(await screen.findByTestId('overlay-editor-probe')).toBeInTheDocument()
  })

  it('passes getCellContent through to be callable', () => {
    const getCellContent = vi.fn((): GridCell => ({
      kind: GridCellKind.Text,
      data: 'x',
      displayData: 'x',
      allowOverlay: false,
      readonly: true,
    }))
    render(
      <GlideDataGrid
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={getCellContent}
        data-testid="content-grid"
      />
    )
    expect(screen.getByTestId('content-grid')).toBeInTheDocument()
  })

  it('uses DEFAULT_COLUMN_WIDTH (120) for columns without an explicit numeric width', () => {
    render(
      <div style={DEFAULT_HOST_SIZE}>
        <GlideDataGrid
          columns={[{ id: 'name', title: 'Name' }]}
          rows={[]}
          getCellContent={vi.fn()}
          data-testid="default-width-grid"
        />
      </div>
    )
    expect(screen.getByTestId('default-width-grid')).toHaveAttribute(
      'data-glide-column-width',
      '[120]'
    )
  })
})
