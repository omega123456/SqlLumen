import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { GridCellKind, type CustomCell, type CustomRenderer } from '@glideapps/glide-data-grid'
import * as useElementSizeModule from '../../../../../hooks/use-element-size'
import { GlideDataGrid } from '../../../../../components/shared/glide/GlideDataGrid'
import {
  openOverlayRequestingWidth,
  mockMutationObserverObserve,
  mockMutationObserverDisconnect,
  cleanUpGlideDataGridTest,
} from './test-helpers'
import {
  NARROW_EDITOR_WIDTH,
  WIDE_EDITOR_WIDTH,
  EXACT_EDITOR_WIDTH,
  LAYER_REFRESH_DELAY_MS,
  MockMutationObserver,
} from './test-constants'

// DataEditor from @glideapps/glide-data-grid is a sealed ESM export that cannot be replaced
// via Object.defineProperty or assignment. Tests here use real DataEditor with canvas polyfill
// (provided by jest-canvas-mock in setup.ts) and verify observable behavior through the host
// container's data attributes, grid handle ref, and the portal overlay constraint logic.
//
// Callback-forwarding tests (onColumnResize, onHeaderClicked, etc.) that previously relied on
// mockDataEditor.mock.lastCall are covered at the CanvasBaseGridView level where GlideDataGrid
// itself is mockable (local module, mutable namespace).

let mockSize = { width: 400, height: 300 }

beforeEach(() => {
  mockMutationObserverObserve.mockClear()
  mockMutationObserverDisconnect.mockClear()
  mockSize = { width: 400, height: 300 }
  vi.stubGlobal('MutationObserver', MockMutationObserver)

  // Provide non-zero dimensions so GlideDataGrid renders DataEditor (not the placeholder)
  vi.spyOn(useElementSizeModule, 'useElementSize').mockImplementation(() => mockSize)
})
afterEach(() => {
  cleanUpGlideDataGridTest()
})

describe('GlideDataGrid', () => {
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
