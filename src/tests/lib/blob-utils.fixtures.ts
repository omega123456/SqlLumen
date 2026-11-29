const RIFF_HEADER = [0x52, 0x49, 0x46, 0x46]
const WEBP_FOURCC = [0x57, 0x45, 0x42, 0x50]

export const SAMPLE_ARBITRARY_BYTES = new Uint8Array([0, 1, 2, 254, 255, 128, 64])

export const PNG_SIGNATURE_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export const PNG_IHDR_ROW_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
])

export const ASCII_ABC_BYTES = new Uint8Array([0x41, 0x42, 0x43])

export const JPEG_APP0_HEADER_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

export const TRUNCATED_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff])

export const JPEG_SOF0_BYTES = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x90, 0x02,
  0x80,
])

export const GIF89A_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x00, 0x10, 0x00,
])

export const GIF_HEADER_BYTES = new Uint8Array([0x47, 0x49, 0x46, 0x38])

export const BMP_HEADER_BYTES = new Uint8Array([0x42, 0x4d])

export const WEBP_HEADER_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
])

export const SVG_SAMPLE_BYTES = new TextEncoder().encode('<svg></svg>')

export const PDF_HEADER_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46])

export const ZIP_HEADER_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04])

export const GZIP_HEADER_BYTES = new Uint8Array([0x1f, 0x8b])

function createBmpTopDownBytes(): Uint8Array {
  const bytes = new Uint8Array(26)
  bytes.set([0x42, 0x4d], 0)
  bytes.set([0x64, 0x00, 0x00, 0x00], 18)
  bytes.set([0xce, 0xff, 0xff, 0xff], 22)
  return bytes
}

function createWebpVp8Bytes(): Uint8Array {
  const bytes = new Uint8Array(32)
  bytes.set(RIFF_HEADER, 0)
  bytes.set(WEBP_FOURCC, 8)
  bytes.set([0x56, 0x50, 0x38, 0x20], 12)
  bytes.set([0x00, 0x01], 26)
  bytes.set([0x80, 0x00], 28)
  return bytes
}

function createWebpVp8xBytes(): Uint8Array {
  const bytes = new Uint8Array(30)
  bytes.set(RIFF_HEADER, 0)
  bytes.set(WEBP_FOURCC, 8)
  bytes.set([0x56, 0x50, 0x38, 0x58], 12)
  bytes.set([0x63, 0x00, 0x00], 24)
  bytes.set([0x31, 0x00, 0x00], 27)
  return bytes
}

function createWebpVp8lBytes(): Uint8Array {
  const bytes = new Uint8Array(25)
  bytes.set(RIFF_HEADER, 0)
  bytes.set(WEBP_FOURCC, 8)
  bytes.set([0x56, 0x50, 0x38, 0x4c], 12)
  bytes[20] = 0x2f
  const packedDimensions = 320 | (122 << 14)
  bytes[21] = packedDimensions & 0xff
  bytes[22] = (packedDimensions >>> 8) & 0xff
  bytes[23] = (packedDimensions >>> 16) & 0xff
  bytes[24] = (packedDimensions >>> 24) & 0xff
  return bytes
}

export const BMP_TOP_DOWN_BYTES = createBmpTopDownBytes()
export const WEBP_VP8_BYTES = createWebpVp8Bytes()
export const WEBP_VP8X_BYTES = createWebpVp8xBytes()
export const WEBP_VP8L_BYTES = createWebpVp8lBytes()

export const INVALID_BLOB_ENVELOPES: readonly unknown[] = [
  null,
  undefined,
  'string',
  42,
  {},
  { __sqllumen_blob__: true, kind: 'other' },
  { __sqllumen_blob__: false, kind: 'bytes', base64: 'x' },
  { __sqllumen_blob__: true, kind: 'bytes' },
  { __sqllumen_blob__: true, kind: 'null', base64: 'x' },
]

export const INVALID_FORMAT_BYTES_INPUTS: readonly number[] = [
  -5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
]
