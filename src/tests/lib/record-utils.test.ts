import { describe, expect, it } from 'vitest'
import { withoutKey } from '../../lib/record-utils'

const DROPPED_VALUE = 2

describe('withoutKey', () => {
  it('returns a copy without the key and leaves the source untouched', () => {
    const source = { kept: 1, dropped: DROPPED_VALUE }
    expect(withoutKey(source, 'dropped')).toEqual({ kept: 1 })
    expect(source).toEqual({ kept: 1, dropped: DROPPED_VALUE })
  })
})
