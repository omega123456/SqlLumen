import { describe, expect, it } from 'vitest'

import {
  base64ToBytes,
  buildEnvelopedPrimaryKeyPairs,
  convertBinaryPrimaryKeyValuesToEnvelopes,
  isBlobEnvelope,
  parseHexPrefixedBytes,
} from '../../lib/blob-utils'
import type { TableDataColumnMeta } from '../../types/schema'
import {
  EXPECTED_BARE_HEX_BYTES,
  EXPECTED_BINARY_PK_BYTES,
  EXPECTED_NUMERIC_PK_PAIRS,
} from './blob-utils.pk.expected'

const NUMERIC_PK_ID = 42

function column(name: string, isBinary: boolean): TableDataColumnMeta {
  return {
    name: name,
    dataType: isBinary ? 'varbinary' : 'int',
    isBooleanAlias: false,
    isNullable: false,
    isPrimaryKey: true,
    isUniqueKey: false,
    hasDefault: false,
    columnDefault: null,
    isBinary: isBinary,
    isAutoIncrement: false,
  }
}

function expectBytes(value: unknown): Uint8Array {
  if (!isBlobEnvelope(value) || value.kind !== 'bytes' || typeof value.base64 !== 'string') {
    throw new Error('Expected a bytes BlobEnvelope with base64 payload')
  }
  return base64ToBytes(value.base64)
}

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
    const columns = [column('id', true)]
    const result = convertBinaryPrimaryKeyValuesToEnvelopes(['id'], columns, { id: null })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.values.id).toBeNull()
  })

  it('converts an empty binary PK ("0x") into an empty envelope', () => {
    const columns = [column('id', true)]
    const result = convertBinaryPrimaryKeyValuesToEnvelopes(['id'], columns, { id: '0x' })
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
    const columns = [column('id', true)]
    const result = buildEnvelopedPrimaryKeyPairs(['id'], columns, {
      id: '0xABCDEF01',
      name: 'ignored',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      const [firstPair, ...extraPairs] = result.pairs
      expect(extraPairs).toEqual([])
      expect(firstPair[0]).toBe('id')
      expect(Array.from(expectBytes(firstPair[1]))).toEqual(EXPECTED_BINARY_PK_BYTES)
    }
  })

  it('passes non-binary PK values through unchanged', () => {
    const columns = [column('id', false)]
    const result = buildEnvelopedPrimaryKeyPairs(['id'], columns, { id: NUMERIC_PK_ID })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.pairs).toEqual(EXPECTED_NUMERIC_PK_PAIRS)
  })
})
