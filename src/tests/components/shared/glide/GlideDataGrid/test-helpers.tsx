import { vi } from 'vitest'
import { createRef } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { GlideDataGrid } from '../../../../../components/shared/glide/GlideDataGrid'
import type { GridHandle } from '../../../../../components/shared/glide/glide-grid-types'
import * as useElementSizeModule from '../../../../../hooks/use-element-size'
import type { ElementSize } from '../../../../../hooks/use-element-size'
import {
  installGlideTestViewport,
  mountGlidePortal,
  removeGlidePortal,
} from '../../../../helpers/glide-grid-harness'
import {
  FIRST_CELL,
  EDITABLE_TEXT_CELL,
  RealMutationObserver,
  MockMutationObserver,
} from './test-constants'
import { DEFAULT_HOST_SIZE, ID_COLUMNS, SINGLE_ROW } from './GlideDataGrid.fixtures'

export function overlayEditorRequestingWidth(requestedWidth: number) {
  return function SizedOverlayEditor() {
    return (
      <div
        data-sqllumen-glide-editor-root="true"
        data-sqllumen-editor-width={String(requestedWidth)}
      />
    )
  }
}

export async function openOverlayRequestingWidth(requestedWidth: number): Promise<HTMLElement> {
  installGlideTestViewport()
  vi.stubGlobal('MutationObserver', RealMutationObserver)
  const portal = mountGlidePortal()
  const SizedOverlayEditor = overlayEditorRequestingWidth(requestedWidth)
  const gridHandle = createRef<GridHandle>()
  render(
    <GlideDataGrid
      ref={gridHandle}
      columns={ID_COLUMNS}
      rows={SINGLE_ROW}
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

export const mockMutationObserverObserve = vi.fn()
export const mockMutationObserverDisconnect = vi.fn()

const stubbedHostSize = { current: DEFAULT_HOST_SIZE }

export function setStubbedHostSize(size: ElementSize): void {
  stubbedHostSize.current = size
}

// Glide's DataEditor is a sealed ESM export that cannot be mocked, so these tests render the real one
export function stubGlideDataGridEnvironment(): void {
  mockMutationObserverObserve.mockClear()
  mockMutationObserverDisconnect.mockClear()
  setStubbedHostSize(DEFAULT_HOST_SIZE)
  vi.stubGlobal('MutationObserver', MockMutationObserver)

  // jsdom has no layout, so the element size is stubbed for GlideDataGrid to mount DataEditor
  vi.spyOn(useElementSizeModule, 'useElementSize').mockImplementation(() => stubbedHostSize.current)
}

export function cleanUpGlideDataGridTest(): void {
  removeGlidePortal()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
}
