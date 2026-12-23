import { vi } from 'vitest'
import { bytesToBase64 } from '../../../../lib/blob-utils'
import type { BlobValueResponse } from '../../../../types/schema'

export const PLUGIN_DIALOG_OPEN = 'plugin:dialog|open'
export const PLUGIN_DIALOG_SAVE = 'plugin:dialog|save'
export const TEXT_BYTES = new TextEncoder().encode('hello world')
export const LOWERCASE_A_BYTE = 0x61
const MAX_PREVIEW_FRAMES = 64
export const TEXT_B64 = bytesToBase64(TEXT_BYTES)

export function bytesResponse(base64: string | null, byteLength: number): BlobValueResponse {
  return { base64: base64, byteLength: byteLength, tooLarge: false }
}

export function controlPreviewFrames() {
  const pending = new Map<number, FrameRequestCallback>()
  let frameId = 0

  vi.mocked(window.requestAnimationFrame).mockImplementation((callback) => {
    frameId += 1
    pending.set(frameId, callback)
    return frameId
  })
  vi.mocked(window.cancelAnimationFrame).mockImplementation((cancelledFrameId) => {
    pending.delete(cancelledFrameId)
  })

  function advance() {
    const callbacks = Array.from(pending.values())
    pending.clear()
    for (const callback of callbacks) callback(0)
  }

  function finish() {
    for (let frameIndex = 0; frameIndex < MAX_PREVIEW_FRAMES; frameIndex += 1) {
      advance()
    }
    if (pending.size > 0) throw new Error('The preview did not finish producing animation frames')
  }

  return { advance, finish }
}

export function cleanUpBlobViewerDialogTest(): void {
  vi.restoreAllMocks()
}

export const baseProps = {
  isOpen: true,
  onClose: vi.fn(),
  mode: 'edit' as const,
  columnLabel: 'photo',
  onApply: vi.fn(),
}

export function makeFile(name: string, bytes: Uint8Array): File {
  const file = new File([bytes.slice().buffer], name)
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => bytes.slice().buffer,
  })
  return file
}

export function setUpBlobViewerDialogTest(): void {
  let counter = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:mock-${counter++}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0)
    return 0
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
}
