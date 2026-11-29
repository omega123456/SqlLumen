import { describe, expect, it } from 'vitest'
import { isCancelInFlight, isTerminalJobStatus, progressPercent } from '../../lib/job-progress'

describe('isTerminalJobStatus', () => {
  it('treats completed, failed and cancelled as terminal', () => {
    expect(isTerminalJobStatus('completed')).toBe(true)
    expect(isTerminalJobStatus('failed')).toBe(true)
    expect(isTerminalJobStatus('cancelled')).toBe(true)
  })
})

const TOTAL_WORK_ITEMS = 10

describe('progressPercent', () => {
  it('treats a missing done count as zero', () => {
    expect(progressPercent(null, TOTAL_WORK_ITEMS)).toBe(0)
  })
})

describe('isCancelInFlight', () => {
  it('is true while a cancel request is pending locally', () => {
    expect(isCancelInFlight(true, null)).toBe(true)
  })
})
