import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { GridCellKind, type CustomCell, type CustomRenderer } from '@glideapps/glide-data-grid'
import { GlideDataGrid } from '../../../../../components/shared/glide/GlideDataGrid'
import {
  openOverlayRequestingWidth,
  cleanUpGlideDataGridTest,
  setStubbedHostSize,
  stubGlideDataGridEnvironment,
} from './test-helpers'
import { WIDER_HOST_SIZE, ID_COLUMNS, SINGLE_ROW } from './GlideDataGrid.fixtures'
import {
  NARROW_EDITOR_WIDTH,
  WIDE_EDITOR_WIDTH,
  EXACT_EDITOR_WIDTH,
  LAYER_REFRESH_DELAY_MS,
} from './test-constants'

beforeEach(() => {
  stubGlideDataGridEnvironment()
})
afterEach(() => {
  cleanUpGlideDataGridTest()
})

function waitForAnimationFrame(): Promise<number> {
  return new Promise((resolve) => requestAnimationFrame(resolve))
}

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
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={vi.fn()}
        provideEditor={provideEditor}
        customRenderers={customRenderers}
        data-testid="editor-grid"
      />
    )

    expect(screen.getByTestId('editor-grid')).toBeInTheDocument()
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

  it('stops rewriting the editor overlay class once the overlay is marked', async () => {
    const overlay = await openOverlayRequestingWidth(NARROW_EDITOR_WIDTH)
    await waitFor(() => {
      expect(overlay.style.width).toBe(`${NARROW_EDITOR_WIDTH}px`)
    })
    const classWrites: MutationRecord[] = []
    const classObserver = new MutationObserver((records) => classWrites.push(...records))
    classObserver.observe(overlay, { attributes: true, attributeFilter: ['class'] })

    await waitForAnimationFrame()
    await waitForAnimationFrame()
    classWrites.push(...classObserver.takeRecords())
    classObserver.disconnect()

    expect(classWrites).toEqual([])
  })

  it('accepts onCellActivated and onCellDoubleClicked props without errors', () => {
    const onCellDoubleClicked = vi.fn()
    const onCellActivated = vi.fn()
    render(
      <GlideDataGrid
        columns={ID_COLUMNS}
        rows={SINGLE_ROW}
        getCellContent={vi.fn()}
        onCellDoubleClicked={onCellDoubleClicked}
        onCellActivated={onCellActivated}
        data-testid="activation-grid"
      />
    )
    expect(screen.getByTestId('activation-grid')).toBeInTheDocument()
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

      setStubbedHostSize(WIDER_HOST_SIZE)
      rerender(grid())
      act(() => vi.advanceTimersByTime(LAYER_REFRESH_DELAY_MS))
      expectPromoted(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
