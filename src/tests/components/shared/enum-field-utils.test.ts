import { describe, it, expect } from 'vitest'
import {
  isEnumColumn,
  isSetColumn,
  getEnumFallbackValue,
  parseSetCellValue,
  serializeSetCellValue,
  ENUM_NULL_SENTINEL,
} from '../../../components/shared/enum-field-utils'
import type { TableDataColumnMeta } from '../../../types/schema'

const EXPECTED_ENUM_NULL_SENTINEL = '__MYSQL_CLIENT_ENUM_NULL__'
const NUMERIC_SET_ENTRY = 2

describe('enum-field-utils', () => {
  describe('ENUM_NULL_SENTINEL', () => {
    it('is a defined string constant', () => {
      expect(ENUM_NULL_SENTINEL).toBe(EXPECTED_ENUM_NULL_SENTINEL)
    })
  })

  describe('isEnumColumn', () => {
    it('returns true when column has non-empty enumValues', () => {
      const meta = { enumValues: ['a', 'b', 'c'] } as TableDataColumnMeta
      expect(isEnumColumn(meta)).toBe(true)
    })

    it('returns false when column has empty enumValues', () => {
      const meta = { enumValues: [] } as unknown as TableDataColumnMeta
      expect(isEnumColumn(meta)).toBe(false)
    })
  })

  describe('getEnumFallbackValue', () => {
    it('returns first enum value for enum column', () => {
      const meta = { enumValues: ['active', 'inactive'] } as TableDataColumnMeta
      expect(getEnumFallbackValue(meta)).toBe('active')
    })

    it('returns empty string for non-enum column', () => {
      const meta = {} as TableDataColumnMeta
      expect(getEnumFallbackValue(meta)).toBe('')
    })
  })

  describe('isSetColumn', () => {
    it('returns true when column has non-empty setValues', () => {
      const meta = { setValues: ['read', 'write'] } as TableDataColumnMeta
      expect(isSetColumn(meta)).toBe(true)
    })
  })

  describe('parseSetCellValue', () => {
    it('returns null for nullish values', () => {
      expect(parseSetCellValue(null)).toBeNull()
      expect(parseSetCellValue(undefined)).toBeNull()
    })

    it('stringifies array values', () => {
      expect(parseSetCellValue(['read', NUMERIC_SET_ENTRY, true])).toEqual(['read', '2', 'true'])
    })

    it('returns an empty array for an empty string', () => {
      expect(parseSetCellValue('')).toEqual([])
    })
  })

  describe('serializeSetCellValue', () => {
    it('returns null for nullish arrays', () => {
      expect(serializeSetCellValue(null)).toBeNull()
      expect(serializeSetCellValue(undefined)).toBeNull()
    })
  })
})
