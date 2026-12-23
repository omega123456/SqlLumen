import { bytesToBase64 } from '../../../../lib/blob-utils'

export const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
export const PNG_B64 = bytesToBase64(PNG_BYTES)

export const PNG_WITH_DIMS = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x03,
])
export const PNG_WITH_DIMS_B64 = bytesToBase64(PNG_WITH_DIMS)

export const HI_BYTES = new Uint8Array([0x68, 0x69])
export const HI_B64 = bytesToBase64(HI_BYTES)

export const BLOB_UPLOAD_CAP_BYTES = 10 * 1024 * 1024
export const OVER_UPLOAD_CAP_BYTES = BLOB_UPLOAD_CAP_BYTES + 1
export const TOO_LARGE_PREVIEW_BYTES = 12 * 1024 * 1024
export const LAST_LARGE_HEX_PREVIEW_ROW =
  '00003ff061 61 61 61 61 61 61 6161 61 61 61 61 61 61 61aaaaaaaaaaaaaaaa'
