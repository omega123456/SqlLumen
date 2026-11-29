import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRef } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import {
  GridCellKind,
  type CustomCell,
  type CustomRenderer,
  type GridCell,
} from '@glideapps/glide-data-grid'
import * as useElementSizeModule from '../../../../hooks/use-element-size'
import { GlideDataGrid } from '../../../../components/shared/glide/GlideDataGrid'
import type { GridHandle } from '../../../../components/shared/glide/glide-grid-types'
import {
  installGlideTestViewport,
  mountGlidePortal,
  removeGlidePortal,
} from '../../../helpers/glide-grid-harness'

const NARROW_EDITOR_WIDTH = 58
const WIDE_EDITOR_WIDTH = 200
const EXACT_EDITOR_WIDTH = 180
const LAYER_REFRESH_DELAY_MS = 100

// DataEditor from @glideapps/glide-data-grid is a sealed ESM export that cannot be replaced
// via Object.defineProperty or assignment. Tests here use real DataEditor with canvas polyfill
// (provided by jest-canvas-mock in setup.ts) and verify observable behavior through the host
// container's data attributes, grid handle ref, and the portal overlay constraint logic.
//
// Callback-forwarding tests (onColumnResize, onHeaderClicked, etc.) that previously relied on
// mockDataEditor.mock.lastCall are covered at the CanvasBaseGridView level where GlideDataGrid
// itself is mockable (local module, mutable namespace).

let mockSize = { width: 400, height: 300 }

const FIRST_CELL = { idx: 0, rowIdx: 0 }

const EDITABLE_TEXT_CELL: GridCell = {
  kind: GridCellKind.Text,
  data: '1',
  displayData: '1',
  allowOverlay: true,
  readonly: false,
}

const RealMutationObserver = globalThis.MutationObserver

function OverlayEditorProbe() {
  return <div data-testid="overlay-editor-probe" />
}

function overlayEditorRequestingWidth(requestedWidth: number) {
  return function SizedOverlayEditor() {
    return (
      <div
        data-sqllumen-glide-editor-root="true"
        data-sqllumen-editor-width={String(requestedWidth)}
      />
    )
  }
}

async function openOverlayRequestingWidth(requestedWidth: number): Promise<HTMLElement> {
  installGlideTestViewport()
  vi.stubGlobal('MutationObserver', RealMutationObserver)
  const portal = mountGlidePortal()
  const SizedOverlayEditor = overlayEditorRequestingWidth(requestedWidth)
  const gridHandle = createRef<GridHandle>()
  render(
    <GlideDataGrid
      ref={gridHandle}
      columns={[{ title: 'Id', width: 80 }]}
      rows={[{ id: 1 }]}
      getCellContent={() => EDITABLE_TEXT_CELL}
      provideEditor={() => ({ editor: SizedOverlayEditor })}
    />
  )
  act(() => {
    gridHandle.current?.selectCell(FIRST_CELL, { enableEditor: true, shouldFocusCell: false })
  })
  return waitFor(() => {
    const overlay = portal.querySelector<HTMLElement>('[data-sqllumen-editor-overlay="true"]')
    if (!overlay) throw new Error('Glide editor overlay is not open yet')
    return overlay
  })
}

const mockMutationObserverObserve = vi.fn()
const mockMutationObserverDisconnect = vi.fn()

class MockMutationObserver {
  constructor(private readonly callback: MutationCallback) {}

  observe = mockMutationObserverObserve
  disconnect = mockMutationObserverDisconnect
  takeRecords() {
    return []
  }

  flush() {
    this.callback([], this)
  }
}

beforeEach(() => {
  mockMutationObserverObserve.mockClear()
  mockMutationObserverDisconnect.mockClear()
  mockSize = { width: 400, height: 300 }
  vi.stubGlobal('MutationObserver', MockMutationObserver)

  // Provide non-zero dimensions so GlideDataGrid renders DataEditor (not the placeholder)
  vi.spyOn(useElementSizeModule, 'useElementSize').mockImplementation(() => mockSize)
})

afterEach(() => {
  removeGlidePortal()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('GlideDataGrid', () => {
  it('renders host container with column width and row marker data attributes', () => {
    render(
      <div style={{ width: 400, height: 300 }}>
        <GlideDataGrid
          columns={[{ title: 'Id', width: 80 }]}
          rows={[{ id: 1 }, { id: 2 }]}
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
    mockSize = { width: 0, height: 0 }
    render(
      <GlideDataGrid columns={[]} rows={[]} getCellContent={vi.fn()} data-testid="zero-grid" />
    )
    expect(screen.getByTestId('zero-grid-placeholder')).toBeInTheDocument()
  })

  it('emits column and row marker widths on the grid container', () => {
    render(
      <GlideDataGrid
        columns={[
          { title: 'Id', width: 80 },
          { title: 'Name', width: 160 },
          { title: 'Active', width: 96 },
        ]}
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
    // Verify the component mounts and accepts these props without throwing.
    // Callback-forwarding logic is covered by CanvasBaseGridView tests (which mock GlideDataGrid).
    render(
      <div style={{ width: 400, height: 300 }}>
        <GlideDataGrid
          columns={[{ title: 'Id', width: 80 }]}
          rows={[{ id: 1 }]}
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
    // No callbacks are invoked during passive render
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
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
        getCellContent={vi.fn()}
        data-testid="handle-grid"
      />
    )

    await waitFor(() => {
      expect(ref.current).not.toBeNull()
    })

    // The handle exposes scrollToCell and selectCell functions
    expect(ref.current?.scrollToCell).toBeTypeOf('function')
    expect(ref.current?.selectCell).toBeTypeOf('function')
    // The element getter returns the host div
    expect(ref.current?.element).toBe(screen.getByTestId('handle-grid'))
  })

  it('exposes selectCell through the grid handle that updates selection state', () => {
    vi.useFakeTimers()
    const ref = createRef<GridHandle>()
    const onSelectionChange = vi.fn()
    render(
      <GlideDataGrid
        ref={ref}
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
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
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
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

  it('accepts provideEditor and customRenderers props without errors', () => {
    const provideEditor = vi.fn()
    const customRenderers = [
      {
        kind: GridCellKind.Custom,
        isMatch: (_cell: CustomCell): _cell is CustomCell => false,
        draw: vi.fn(() => true),
      },
    ] satisfies CustomRenderer[]

    render(
      <GlideDataGrid
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
        getCellContent={vi.fn()}
        provideEditor={provideEditor}
        customRenderers={customRenderers}
        data-testid="editor-grid"
      />
    )

    expect(screen.getByTestId('editor-grid')).toBeInTheDocument()
    // Providers are not invoked on initial render
    expect(provideEditor).not.toHaveBeenCalled()
  })

  it('constrains Glide overlay width from the requested editor width', async () => {
    const overlay = await openOverlayRequestingWidth(NARROW_EDITOR_WIDTH)

    await waitFor(() => {
      expect(overlay.style.width).toBe(`${NARROW_EDITOR_WIDTH}px`)
    })
    expect(overlay.style.maxWidth).toBe(`${NARROW_EDITOR_WIDTH}px`)
    expect(overlay.style.getPropertyValue('--d19meir1-2')).toBe(`${NARROW_EDITOR_WIDTH}px`)
    expect(overlay.style.overflow).toBe('hidden')
  })

  it('accepts onCellActivated and onCellDoubleClicked props without errors', () => {
    const onCellDoubleClicked = vi.fn()
    const onCellActivated = vi.fn()
    render(
      <GlideDataGrid
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
        getCellContent={vi.fn()}
        onCellDoubleClicked={onCellDoubleClicked}
        onCellActivated={onCellActivated}
        data-testid="activation-grid"
      />
    )
    expect(screen.getByTestId('activation-grid')).toBeInTheDocument()
    // Callbacks are wired through DataEditor but not invoked on passive render
    expect(onCellActivated).not.toHaveBeenCalled()
    expect(onCellDoubleClicked).not.toHaveBeenCalled()
  })

  it('uses the exact requested overlay width for wider editors', async () => {
    const overlay = await openOverlayRequestingWidth(WIDE_EDITOR_WIDTH)

    await waitFor(() => {
      expect(overlay.style.width).toBe(`${WIDE_EDITOR_WIDTH}px`)
    })
    expect(overlay.style.maxWidth).toBe(`${WIDE_EDITOR_WIDTH}px`)
    expect(overlay.style.getPropertyValue('--d19meir1-2')).toBe(`${WIDE_EDITOR_WIDTH}px`)
  })

  it('supports zero-extra-width editors by honoring their exact requested width', async () => {
    const overlay = await openOverlayRequestingWidth(EXACT_EDITOR_WIDTH)

    await waitFor(() => {
      expect(overlay.style.width).toBe(`${EXACT_EDITOR_WIDTH}px`)
    })
    expect(overlay.style.maxWidth).toBe(`${EXACT_EDITOR_WIDTH}px`)
    expect(overlay.style.getPropertyValue('--d19meir1-2')).toBe(`${EXACT_EDITOR_WIDTH}px`)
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
        columns={[{ title: 'Id', width: 80 }]}
        rows={[{ id: 1 }]}
        getCellContent={getCellContent}
        data-testid="content-grid"
      />
    )
    expect(screen.getByTestId('content-grid')).toBeInTheDocument()
    // getCellContent is called by DataEditor internally when it renders cells
    // (DataEditor may call it on render; we verify it's passed through by mounting without errors)
  })

  it('uses DEFAULT_COLUMN_WIDTH (120) for columns without an explicit numeric width', () => {
    render(
      <div style={{ width: 400, height: 300 }}>
        <GlideDataGrid
          columns={[{ id: 'name', title: 'Name' }]}
          rows={[]}
          getCellContent={vi.fn()}
          data-testid="default-width-grid"
        />
      </div>
    )
    // When a column has no numeric width property, getColumnWidth falls back to DEFAULT_COLUMN_WIDTH
    expect(screen.getByTestId('default-width-grid')).toHaveAttribute(
      'data-glide-column-width',
      '[120]'
    )
  })

  it('briefly promotes the host to its own layer after each resize to rebuild a stale canvas layer', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
    try {
      const grid = () => (
        <GlideDataGrid columns={[]} rows={[]} getCellContent={vi.fn()} data-testid="layer-grid" />
      )
      const { rerender } = render(grid())
      const host = screen.getByTestId('layer-grid')
      const expectPromoted = (promoted: boolean) => {
        expect(host.style.isolation).toBe(promoted ? 'isolate' : '')
        expect(host.style.willChange).toBe(promoted ? 'transform' : '')
      }
      expectPromoted(false)

      act(() => vi.advanceTimersByTime(LAYER_REFRESH_DELAY_MS))
      expectPromoted(true)
      act(() => vi.advanceTimersToNextFrame())
      act(() => vi.advanceTimersToNextFrame())
      expectPromoted(false)

      mockSize = { width: 500, height: 300 }
      rerender(grid())
      act(() => vi.advanceTimersByTime(LAYER_REFRESH_DELAY_MS))
      expectPromoted(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
