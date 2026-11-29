import { GridCellKind, type GridCell } from '@glideapps/glide-data-grid'
import { mockMutationObserverObserve, mockMutationObserverDisconnect } from './test-helpers'

export const NARROW_EDITOR_WIDTH = 58
export const WIDE_EDITOR_WIDTH = 200
export const EXACT_EDITOR_WIDTH = 180
export const LAYER_REFRESH_DELAY_MS = 100
export const FIRST_CELL = { idx: 0, rowIdx: 0 }

export const EDITABLE_TEXT_CELL: GridCell = {
  kind: GridCellKind.Text,
  data: '1',
  displayData: '1',
  allowOverlay: true,
  readonly: false,
}

export const RealMutationObserver = globalThis.MutationObserver

export class MockMutationObserver {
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
