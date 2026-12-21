import { describe, it, expect } from 'vitest'
import {
  elapsedParts,
  formatElapsedTime,
  formatShortSeconds,
  formatSpacedDuration,
  formatTimeLimit,
} from '../../lib/elapsed-time'
import { EXPECTED_ONE_HOUR_TWO_MIN_THREE_SEC } from './elapsed-time.expected'

const NEGATIVE_DURATION_MS = -100
const NEGATIVE_ONE_MS = -1
const ONE_MINUTE_TWENTY_THREE_SECONDS_MS = 83_000
const ONE_HOUR_TWO_MINUTES_THREE_SECONDS_MS = 3_723_000
const ONE_HOUR_TWO_MINUTES_THREE_SECONDS_ALMOST_FOUR_MS = 3_723_999
const TWENTY_FIVE_HOURS_ONE_MINUTE_ONE_SECOND_MS = 90_061_000
const JUST_UNDER_ONE_SECOND_MS = 999
const ONE_AND_A_QUARTER_SECONDS_MS = 1_250
const FOUR_TENTHS_OF_A_SECOND_MS = 420
const SIXTY_SECONDS_AND_A_BIT_MS = 60_012
const SUB_MINUTE_LIMIT_SECONDS = 45
const ONE_MINUTE_LIMIT_SECONDS = 60
const UNEVEN_LIMIT_SECONDS = 90

describe('formatElapsedTime', () => {
  it('returns "0s" for 0ms', () => expect(formatElapsedTime(0)).toBe('0s'))
  it('returns "0s" for negative values', () =>
    expect(formatElapsedTime(NEGATIVE_DURATION_MS)).toBe('0s'))
  it('returns "1m 23s" for 83000ms', () =>
    expect(formatElapsedTime(ONE_MINUTE_TWENTY_THREE_SECONDS_MS)).toBe('1m 23s'))
  it('returns "1h 2m 3s" for 3723000ms', () =>
    expect(formatElapsedTime(ONE_HOUR_TWO_MINUTES_THREE_SECONDS_MS)).toBe('1h 2m 3s'))
  it('keeps counting hours past one day', () =>
    expect(formatElapsedTime(TWENTY_FIVE_HOURS_ONE_MINUTE_ONE_SECOND_MS)).toBe('25h 1m 1s'))
})

describe('elapsedParts', () => {
  it('splits elapsed time into hours, minutes of the hour and seconds of the minute', () => {
    expect(elapsedParts(ONE_HOUR_TWO_MINUTES_THREE_SECONDS_ALMOST_FOUR_MS)).toEqual(
      EXPECTED_ONE_HOUR_TWO_MIN_THREE_SEC
    )
  })

  it('clamps negative values to zero', () => {
    expect(elapsedParts(NEGATIVE_ONE_MS)).toEqual({
      hours: 0,
      minutesOfHour: 0,
      totalMinutes: 0,
      secondsOfMinute: 0,
    })
  })
})

describe('short durations', () => {
  it('formats a read limit in whole minutes without rounding other limits', () => {
    expect(formatTimeLimit(SUB_MINUTE_LIMIT_SECONDS)).toBe('45 s')
    expect(formatTimeLimit(ONE_MINUTE_LIMIT_SECONDS)).toBe('1 min')
    expect(formatTimeLimit(UNEVEN_LIMIT_SECONDS)).toBe('90 s')
  })

  it('shows milliseconds below one second', () => {
    expect(formatSpacedDuration(JUST_UNDER_ONE_SECOND_MS)).toBe('999 ms')
  })

  it('shows one decimal of seconds from one second up', () => {
    expect(formatSpacedDuration(ONE_AND_A_QUARTER_SECONDS_MS)).toBe('1.3 s')
  })

  it('shows short seconds with one decimal below ten seconds and whole seconds from ten', () => {
    expect(formatShortSeconds(FOUR_TENTHS_OF_A_SECOND_MS)).toBe('0.4 s')
    expect(formatShortSeconds(SIXTY_SECONDS_AND_A_BIT_MS)).toBe('60 s')
  })
})
