import { describe, expect, it } from 'vitest'
import {
  parseTimeInput,
  withCurrentTimeOfDay,
  withTimeOfDayOf,
} from '../../../../components/shared/date-time-picker/date-time-picker-model'
import { PARSE_TIME_INPUT_CASES, TIME_OF_DAY_FIXTURES } from './date-time-picker-model.expected'

describe('parseTimeInput', () => {
  it('parses padded and unpadded H:m:s input', () => {
    for (const testCase of PARSE_TIME_INPUT_CASES) {
      expect(parseTimeInput(testCase.input)).toEqual(testCase.expected)
    }
  })
})

describe('time-of-day helpers', () => {
  const target = TIME_OF_DAY_FIXTURES.targetDate()

  it('copies the time of day from another date without mutating the target', () => {
    const result = withTimeOfDayOf(target, TIME_OF_DAY_FIXTURES.sourceDate())

    expect(result).toEqual(TIME_OF_DAY_FIXTURES.expectedCopiedDate())
    expect(target).toEqual(TIME_OF_DAY_FIXTURES.targetDate())
  })

  it('prefers the current local date, then the typed time, then leaves the target', () => {
    const fromLocalDate = withCurrentTimeOfDay(target, {
      localDate: TIME_OF_DAY_FIXTURES.localDateSource(),
      timeInput: TIME_OF_DAY_FIXTURES.typedTimeInput,
    })
    const fromInput = withCurrentTimeOfDay(target, {
      localDate: null,
      timeInput: TIME_OF_DAY_FIXTURES.typedTimeInput,
    })
    const unchanged = withCurrentTimeOfDay(target, {
      localDate: null,
      timeInput: TIME_OF_DAY_FIXTURES.invalidTimeInput,
    })

    expect(fromLocalDate).toEqual(TIME_OF_DAY_FIXTURES.expectedFromLocalDate())
    expect(fromInput).toEqual(TIME_OF_DAY_FIXTURES.expectedFromTypedInput())
    expect(unchanged).toBe(target)
  })
})
