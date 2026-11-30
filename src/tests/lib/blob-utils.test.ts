import { describe, expect, it } from 'vitest'

import {
  base64ByteLength,
  base64ToBytes,
  blobPlaceholder,
  blobTypeLabel,
  buildEnvelopedPrimaryKeyPairs,
  bytesEnvelope,
  bytesToBase64,
  convertBinaryPrimaryKeyValuesToEnvelopes,
  decodeUtf8BestEffort,
  detectBlobExtension,
  emptyEnvelope,
  envelopeForBytes,
  formatBytes,
  formatHexDump,
  isBinaryDataType,
  isBlobEnvelope,
  isBlobPlaceholderText,
  parseHexPrefixedBytes,
  parsePastedBytes,
  readImageDimensions,
  sniffImageMime,
} from '../../lib/blob-utils'
import { bytesOfBlobEnvelope } from '../helpers/blob-envelope-test-utils'
import { makeTableColumnMeta } from '../helpers/column-meta-fixtures'
import {
  BASE64_BYTE_LENGTH_CASES,
  BLOB_PLACEHOLDER_CASES,
  BLOB_TYPE_LABEL_CASES,
  EXPECTED_ASCII_ABC_HEX_DUMP,
  EXPECTED_BARE_HEX_BYTES,
  EXPECTED_BINARY_PK_BYTES,
  EXPECTED_BYTES_ENVELOPE,
  EXPECTED_IMAGE_DIMENSIONS,
  EXPECTED_NUMERIC_PK_PAIRS,
  EXPECTED_PNG_IHDR_HEX_DUMP,
  FORMAT_BYTES_CASES,
  SAMPLE_BYTES_BASE64,
} from './blob-utils.expected'
import {
  ASCII_ABC_BYTES,
  BMP_TOP_DOWN_BYTES,
  GIF89A_BYTES,
  INVALID_BLOB_ENVELOPES,
  INVALID_FORMAT_BYTES_INPUTS,
  JPEG_APP0_HEADER_BYTES,
  JPEG_SOF0_BYTES,
  PNG_IHDR_ROW_BYTES,
  PNG_SIGNATURE_BYTES,
  SAMPLE_ARBITRARY_BYTES,
  TRUNCATED_JPEG_BYTES,
  WEBP_VP8L_BYTES,
  WEBP_VP8X_BYTES,
  WEBP_VP8_BYTES,
} from './blob-utils.fixtures'

describe('isBlobPlaceholderText', () => {
  it('recognises the BLOB display placeholder', () => {
    expect(isBlobPlaceholderText('[BLOB - 4 KB]')).toBe(true)
  })
})

describe('envelopeForBytes', () => {
  it('returns the empty envelope for zero bytes', () => {
    expect(envelopeForBytes(new Uint8Array())).toEqual(emptyEnvelope())
  })
})

describe('isBinaryDataType', () => {
  it('returns false for non-binary types and empty input', () => {
    expect(isBinaryDataType('varchar')).toBe(false)
    expect(isBinaryDataType('int')).toBe(false)
    expect(isBinaryDataType('text')).toBe(false)
    expect(isBinaryDataType('')).toBe(false)
  })
})

describe('base64 ↔ bytes', () => {
  it('round-trips arbitrary bytes', () => {
    const encodedBase64 = bytesToBase64(SAMPLE_ARBITRARY_BYTES)
    expect(base64ToBytes(encodedBase64)).toEqual(SAMPLE_ARBITRARY_BYTES)
  })
})

describe('parsePastedBytes', () => {
  it('rejects empty input', () => {
    const result = parsePastedBytes('   ')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/no data/i)
  })

  it('rejects odd-length hex', () => {
    const result = parsePastedBytes('abc')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/odd/i)
  })
})

describe('formatHexDump', () => {
  it('formats a single full 16-byte row with offset and ASCII', () => {
    expect(formatHexDump(PNG_IHDR_ROW_BYTES)).toEqual(EXPECTED_PNG_IHDR_HEX_DUMP)
  })

  it('handles a partial final row without padding entries', () => {
    expect(formatHexDump(ASCII_ABC_BYTES)).toEqual(EXPECTED_ASCII_ABC_HEX_DUMP)
  })
})

describe('decodeUtf8BestEffort', () => {
  it('decodes valid UTF-8', () => {
    const bytes = new TextEncoder().encode('héllo')
    expect(decodeUtf8BestEffort(bytes)).toBe('héllo')
  })
})

describe('sniffImageMime', () => {
  it('detects PNG', () => {
    expect(sniffImageMime(PNG_SIGNATURE_BYTES)).toBe('image/png')
  })

  it('detects JPEG', () => {
    expect(sniffImageMime(JPEG_APP0_HEADER_BYTES)).toBe('image/jpeg')
  })
})

describe('detectBlobExtension', () => {
  it('detects PNG', () => {
    expect(detectBlobExtension(PNG_SIGNATURE_BYTES)).toBe('.png')
  })

  it('detects JPEG', () => {
    expect(detectBlobExtension(JPEG_APP0_HEADER_BYTES)).toBe('.jpg')
  })
})

describe('readImageDimensions', () => {
  it('reads JPEG dimensions by scanning to the SOF0 marker', () => {
    expect(readImageDimensions(JPEG_SOF0_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.jpeg)
  })

  it('reads GIF dimensions from the logical screen descriptor', () => {
    expect(readImageDimensions(GIF89A_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.gif)
  })

  it('reads BMP dimensions from the DIB header (absolute height)', () => {
    expect(readImageDimensions(BMP_TOP_DOWN_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.bmp)
  })

  it('reads WebP (VP8) dimensions', () => {
    expect(readImageDimensions(WEBP_VP8_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.webpVp8)
  })

  it('reads WebP (VP8X) dimensions', () => {
    expect(readImageDimensions(WEBP_VP8X_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.webpVp8x)
  })

  it('reads WebP (VP8L) dimensions', () => {
    expect(readImageDimensions(WEBP_VP8L_BYTES)).toEqual(EXPECTED_IMAGE_DIMENSIONS.webpVp8l)
  })

  it('returns null for truncated PNG and JPEG headers', () => {
    expect(readImageDimensions(PNG_SIGNATURE_BYTES)).toBeNull()
    expect(readImageDimensions(TRUNCATED_JPEG_BYTES)).toBeNull()
  })
})

describe('blobTypeLabel', () => {
  it('labels each recognised format', () => {
    const actualLabels = BLOB_TYPE_LABEL_CASES.map((testCase) => blobTypeLabel(testCase.bytes))
    const expectedLabels = BLOB_TYPE_LABEL_CASES.map((testCase) => testCase.expectedLabel)
    expect(actualLabels).toEqual(expectedLabels)
  })
})

describe('blob-envelope builders and detector', () => {
  it('bytesEnvelope produces the exact shape', () => {
    expect(bytesEnvelope(SAMPLE_BYTES_BASE64)).toEqual(EXPECTED_BYTES_ENVELOPE)
  })

  it('isBlobEnvelope rejects invalid values', () => {
    const detections = INVALID_BLOB_ENVELOPES.map((candidate) => isBlobEnvelope(candidate))
    const expected = INVALID_BLOB_ENVELOPES.map(() => false)
    expect(detections).toEqual(expected)
  })
})

describe('blobPlaceholder', () => {
  it('renders without the modified flag', () => {
    const actualTexts = BLOB_PLACEHOLDER_CASES.map((testCase) =>
      blobPlaceholder(testCase.byteLength)
    )
    const expectedTexts = BLOB_PLACEHOLDER_CASES.map((testCase) => testCase.expectedText)
    expect(actualTexts).toEqual(expectedTexts)
  })
})

describe('formatBytes', () => {
  it('scales into KB / MB / GB / TB with up to one decimal', () => {
    const actualTexts = FORMAT_BYTES_CASES.map((testCase) => formatBytes(testCase.bytes))
    const expectedTexts = FORMAT_BYTES_CASES.map((testCase) => testCase.expectedText)
    expect(actualTexts).toEqual(expectedTexts)
  })

  it('renders negative / non-finite inputs as 0 B', () => {
    const actualTexts = INVALID_FORMAT_BYTES_INPUTS.map((value) => formatBytes(value))
    const expectedTexts = INVALID_FORMAT_BYTES_INPUTS.map(() => '0 B')
    expect(actualTexts).toEqual(expectedTexts)
  })
})

describe('base64ByteLength', () => {
  it('computes decoded byte length without allocating', () => {
    const actualLengths = BASE64_BYTE_LENGTH_CASES.map((testCase) =>
      base64ByteLength(testCase.base64)
    )
    const expectedLengths = BASE64_BYTE_LENGTH_CASES.map((testCase) => testCase.expectedByteLength)
    expect(actualLengths).toEqual(expectedLengths)
  })
})

const NUMERIC_PK_ID = 42

const BINARY_PK_COLUMNS = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'varbinary',
    isNullable: false,
    isPrimaryKey: true,
    isBinary: true,
  }),
]

const NUMERIC_PK_COLUMNS = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'int',
    isNullable: false,
    isPrimaryKey: true,
    isBinary: false,
  }),
]

describe('parseHexPrefixedBytes', () => {
  it('parses a bare (unprefixed) hex string', () => {
    const result = parseHexPrefixedBytes('FF00')
    expect(result.ok).toBe(true)
    if (result.ok) expect(Array.from(result.bytes)).toEqual(EXPECTED_BARE_HEX_BYTES)
  })

  it('rejects an odd number of hex digits', () => {
    const result = parseHexPrefixedBytes('0xABC')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/odd/i)
  })
})

describe('convertBinaryPrimaryKeyValuesToEnvelopes', () => {
  it('passes through null values', () => {
    const result = convertBinaryPrimaryKeyValuesToEnvelopes(['id'], BINARY_PK_COLUMNS, {
      id: null,
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.values.id).toBeNull()
  })

  it('converts an empty binary PK ("0x") into an empty envelope', () => {
    const result = convertBinaryPrimaryKeyValuesToEnvelopes(['id'], BINARY_PK_COLUMNS, {
      id: '0x',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      const envelope = result.values.id
      if (!isBlobEnvelope(envelope)) {
        throw new Error('Expected BlobEnvelope for empty binary PK')
      }
      expect(envelope.kind).toBe('empty')
    }
  })
})

describe('buildEnvelopedPrimaryKeyPairs', () => {
  it('converts a binary PK hex value into an enveloped pair', () => {
    const result = buildEnvelopedPrimaryKeyPairs(['id'], BINARY_PK_COLUMNS, {
      id: '0xABCDEF01',
      name: 'ignored',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      const [firstPair, ...extraPairs] = result.pairs
      expect(extraPairs).toEqual([])
      expect(firstPair[0]).toBe('id')
      expect(bytesOfBlobEnvelope(firstPair[1])).toEqual(EXPECTED_BINARY_PK_BYTES)
    }
  })

  it('passes non-binary PK values through unchanged', () => {
    const result = buildEnvelopedPrimaryKeyPairs(['id'], NUMERIC_PK_COLUMNS, {
      id: NUMERIC_PK_ID,
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.pairs).toEqual(EXPECTED_NUMERIC_PK_PAIRS)
  })
})
