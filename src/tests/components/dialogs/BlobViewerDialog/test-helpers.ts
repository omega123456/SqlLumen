import { vi } from 'vitest'
import { bytesToBase64 } from '../../../../lib/blob-utils'
import type { BlobValueResponse } from '../../../../types/schema'

export const PLUGIN_DIALOG_OPEN = 'plugin:dialog|open'
export const PLUGIN_DIALOG_SAVE = 'plugin:dialog|save'
export const TEXT_BYTES = new TextEncoder().encode('hello world')
export const LOWERCASE_A_BYTE = 0x61
export const HEX_ROW_BYTES = 16
export const PROGRESSIVE_REVEAL_TIMEOUT_MS = 1500
export const TEXT_B64 = bytesToBase64(TEXT_BYTES)

export function bytesResponse(base64: string | null, byteLength: number): BlobValueResponse {
  return { base64: base64, byteLength: byteLength, tooLarge: false }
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
