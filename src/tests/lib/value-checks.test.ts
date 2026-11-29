import { describe, expect, it } from 'vitest'
import {
  isBlank,
  isIndexInBounds,
  isNonEmptyString,
  isNullish,
  isObjectRecord,
  isNonEmptyList,
  isPositiveFiniteNumber,
  isPositiveNumber,
  isPresentIndex,
  isSameTextIgnoringCase,
} from '../../lib/value-checks'

const HALF_VALUE = 0.5
const QUARTER_VALUE = 0.25
const LIST_LENGTH = 3
const LAST_VALID_INDEX = 2
const POSITIVE_INDEX = 4
const POSITIVE_INTEGER = 3

describe('isPositiveFiniteNumber', () => {
  it('accepts positive finite numbers', () => {
    expect(isPositiveFiniteNumber(1)).toBe(true)
    expect(isPositiveFiniteNumber(HALF_VALUE)).toBe(true)
  })
})

describe('isObjectRecord', () => {
  it('is true for objects and arrays', () => {
    expect(isObjectRecord({ key: 'value' })).toBe(true)
    expect(isObjectRecord([])).toBe(true)
  })
})

describe('isNullish', () => {
  it('is true for null and undefined', () => {
    expect(isNullish(null)).toBe(true)
    expect(isNullish(undefined)).toBe(true)
  })
})

describe('isIndexInBounds', () => {
  it('accepts indexes from zero up to the length', () => {
    expect(isIndexInBounds(0, LIST_LENGTH)).toBe(true)
    expect(isIndexInBounds(LAST_VALID_INDEX, LIST_LENGTH)).toBe(true)
  })
})

describe('isBlank', () => {
  it('is true for empty and whitespace-only text', () => {
    expect(isBlank('')).toBe(true)
    expect(isBlank('  \t\n')).toBe(true)
  })
})

describe('isNonEmptyString', () => {
  it('is true only for strings with at least one character', () => {
    expect(isNonEmptyString('a')).toBe(true)
    expect(isNonEmptyString(' ')).toBe(true)
  })
})

describe('isPresentIndex', () => {
  it('accepts zero and positive indexes', () => {
    expect(isPresentIndex(0)).toBe(true)
    expect(isPresentIndex(POSITIVE_INDEX)).toBe(true)
  })
})

describe('isPositiveNumber', () => {
  it('accepts numbers above zero', () => {
    expect(isPositiveNumber(POSITIVE_INTEGER)).toBe(true)
    expect(isPositiveNumber(QUARTER_VALUE)).toBe(true)
  })
})

describe('isNonEmptyList', () => {
  it('is true only when the list has items', () => {
    expect(isNonEmptyList([0])).toBe(true)
    expect(isNonEmptyList([])).toBe(false)
  })
})

describe('isSameTextIgnoringCase', () => {
  it('compares text without regard to letter case', () => {
    expect(isSameTextIgnoringCase('Users', 'users')).toBe(true)
    expect(isSameTextIgnoringCase('USERS', 'Users')).toBe(true)
    expect(isSameTextIgnoringCase('users', 'orders')).toBe(false)
  })
})
