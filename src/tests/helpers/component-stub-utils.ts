import type { Mock, MockInstance } from 'vitest'

type MockWithLastCall = Pick<Mock | MockInstance, 'mock'>

export function lastCallProps<TProps>(mockFn: MockWithLastCall): TProps {
  const lastCall = mockFn.mock.lastCall
  if (!lastCall) {
    throw new Error('Expected mock component to have been rendered at least once')
  }
  return lastCall[0] as TProps
}

export function lastGridProps<TProps>(mockFn: MockWithLastCall): TProps {
  return lastCallProps<TProps>(mockFn)
}
