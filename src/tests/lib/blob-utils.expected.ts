import type { HexDumpRow, ImageDimensions } from '../../lib/blob-utils'
import type { BlobEnvelope } from '../../types/schema'
import {
  BMP_HEADER_BYTES,
  GIF_HEADER_BYTES,
  GZIP_HEADER_BYTES,
  JPEG_APP0_HEADER_BYTES,
  PDF_HEADER_BYTES,
  PNG_SIGNATURE_BYTES,
  SVG_SAMPLE_BYTES,
  WEBP_HEADER_BYTES,
  ZIP_HEADER_BYTES,
} from './blob-utils.fixtures'

export const EXPECTED_PNG_IHDR_HEX_DUMP: HexDumpRow[] = [
  {
    offset: '00000000',
    hexBytes: [
      '89',
      '50',
      '4e',
      '47',
      '0d',
      '0a',
      '1a',
      '0a',
      '00',
      '00',
      '00',
      '0d',
      '49',
      '48',
      '44',
      '52',
    ],
    ascii: '.PNG........IHDR',
  },
]

export const EXPECTED_ASCII_ABC_HEX_DUMP: HexDumpRow[] = [
  {
    offset: '00000000',
    hexBytes: ['41', '42', '43'],
    ascii: 'ABC',
  },
]

export const EXPECTED_IMAGE_DIMENSIONS: Record<string, ImageDimensions> = {
  jpeg: { width: 640, height: 400 },
  gif: { width: 32, height: 16 },
  bmp: { width: 100, height: 50 },
  webpVp8: { width: 256, height: 128 },
  webpVp8x: { width: 100, height: 50 },
  webpVp8l: { width: 321, height: 123 },
}

export interface BlobTypeLabelCase {
  bytes: Uint8Array
  expectedLabel: string
}

export const BLOB_TYPE_LABEL_CASES: readonly BlobTypeLabelCase[] = [
  { bytes: PNG_SIGNATURE_BYTES, expectedLabel: 'PNG image' },
  { bytes: JPEG_APP0_HEADER_BYTES, expectedLabel: 'JPEG image' },
  { bytes: GIF_HEADER_BYTES, expectedLabel: 'GIF image' },
  { bytes: BMP_HEADER_BYTES, expectedLabel: 'BMP image' },
  { bytes: WEBP_HEADER_BYTES, expectedLabel: 'WebP image' },
  { bytes: SVG_SAMPLE_BYTES, expectedLabel: 'SVG image' },
  { bytes: PDF_HEADER_BYTES, expectedLabel: 'PDF document' },
  { bytes: ZIP_HEADER_BYTES, expectedLabel: 'ZIP archive' },
  { bytes: GZIP_HEADER_BYTES, expectedLabel: 'Gzip archive' },
]

export const SAMPLE_BYTES_BASE64 = 'QUJD'

export const EXPECTED_BYTES_ENVELOPE: BlobEnvelope = {
  __sqllumen_blob__: true,
  kind: 'bytes',
  base64: SAMPLE_BYTES_BASE64,
}

export interface BlobPlaceholderCase {
  byteLength: number
  expectedText: string
}

export const BLOB_PLACEHOLDER_CASES: readonly BlobPlaceholderCase[] = [
  { byteLength: 24, expectedText: '[BLOB - 24 B]' },
  { byteLength: 0, expectedText: '[BLOB - 0 B]' },
  { byteLength: 4096, expectedText: '[BLOB - 4 KB]' },
]

export interface FormatBytesCase {
  bytes: number
  expectedText: string
}

export const FORMAT_BYTES_CASES: readonly FormatBytesCase[] = [
  { bytes: 1024, expectedText: '1 KB' },
  { bytes: 1536, expectedText: '1.5 KB' },
  { bytes: 4096, expectedText: '4 KB' },
  { bytes: 12 * 1024 * 1024, expectedText: '12 MB' },
  { bytes: 1024 ** 3, expectedText: '1 GB' },
  { bytes: 1024 ** 4, expectedText: '1 TB' },
  { bytes: 5 * 1024 ** 4, expectedText: '5 TB' },
]

export interface Base64ByteLengthCase {
  base64: string
  expectedByteLength: number
}

export const BASE64_BYTE_LENGTH_CASES: readonly Base64ByteLengthCase[] = [
  { base64: '', expectedByteLength: 0 },
  { base64: 'aGk=', expectedByteLength: 2 },
  { base64: 'SGVsbG8=', expectedByteLength: 5 },
  { base64: 'Zm9vYmFy', expectedByteLength: 6 },
]

export const EXPECTED_BARE_HEX_BYTES = [0xff, 0x00]
export const EXPECTED_BINARY_PK_BYTES = [0xab, 0xcd, 0xef, 0x01]
export const EXPECTED_NUMERIC_PK_PAIRS = [['id', 42]]
