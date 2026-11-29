import { vi } from 'vitest'
import { createRef } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { GlideDataGrid } from '../../../../../components/shared/glide/GlideDataGrid'
import type { GridHandle } from '../../../../../components/shared/glide/glide-grid-types'
import {
  installGlideTestViewport,
  mountGlidePortal,
  removeGlidePortal,
} from '../../../../helpers/glide-grid-harness'
import { FIRST_CELL, EDITABLE_TEXT_CELL, RealMutationObserver } from './test-constants'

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

export const mockMutationObserverObserve = vi.fn()
export const mockMutationObserverDisconnect = vi.fn()

export function cleanUpGlideDataGridTest(): void {
  removeGlidePortal()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
}
