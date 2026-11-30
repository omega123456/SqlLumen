import { describe, expect, it } from 'vitest'
import { isIdleProcessRow } from '../../lib/processlist-filter'
import { PROCESS_ROWS } from './processlist-filter.fixtures'

describe('processlist-filter', () => {
  it('treats idle state as idle regardless of casing', () => {
    expect(isIdleProcessRow(PROCESS_ROWS[1])).toBe(true)
  })

  it('treats blank query info as idle', () => {
    expect(isIdleProcessRow(PROCESS_ROWS[2])).toBe(true)
  })
})
