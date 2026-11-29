import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadModule() {
  vi.resetModules()
  return import('../../lib/processlist-time')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

const PLAYWRIGHT_FIXED_YEAR = 2025
const PLAYWRIGHT_FIXED_NOON_HOUR = 12

describe('processlist-time', () => {
  it('uses a fixed local noon timestamp for Playwright runs', async () => {
    vi.stubEnv('VITE_PLAYWRIGHT', 'true')

    const { formatProcessListRefreshTime, getProcessListRefreshTimestamp } = await loadModule()

    const fixedTimestamp = getProcessListRefreshTimestamp()
    expect(fixedTimestamp).toBe(
      new Date(PLAYWRIGHT_FIXED_YEAR, 0, 1, PLAYWRIGHT_FIXED_NOON_HOUR, 0, 0).getTime()
    )
    expect(formatProcessListRefreshTime(fixedTimestamp)).toBe('12:00:00')
  })
})
