export const PARSE_TIME_INPUT_CASES = [
  { input: '09:05:07', expected: { hours: 9, minutes: 5, seconds: 7 } },
  { input: '1:2:3', expected: { hours: 1, minutes: 2, seconds: 3 } },
  { input: '23:59:59', expected: { hours: 23, minutes: 59, seconds: 59 } },
]

export const TIME_OF_DAY_FIXTURES = {
  targetDate: () => new Date(2026, 5, 6, 1, 2, 3),
  sourceDate: () => new Date(2020, 0, 1, 14, 15, 16),
  expectedCopiedDate: () => new Date(2026, 5, 6, 14, 15, 16),
  localDateSource: () => new Date(2020, 0, 1, 4, 5, 6),
  typedTimeInput: '07:08:09',
  invalidTimeInput: 'nope',
  expectedFromLocalDate: () => new Date(2026, 5, 6, 4, 5, 6),
  expectedFromTypedInput: () => new Date(2026, 5, 6, 7, 8, 9),
}
