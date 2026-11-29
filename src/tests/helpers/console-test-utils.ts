import { afterEach, vi } from 'vitest'

type ConsoleLevel = 'error' | 'warn' | 'log' | 'info' | 'debug'

const activeConsoleSpies = new Set<ReturnType<typeof vi.spyOn>>()

afterEach(() => {
  for (const spy of activeConsoleSpies) {
    spy.mockRestore()
  }
  activeConsoleSpies.clear()
})

export function silenceConsole(level: ConsoleLevel = 'error') {
  const spy = vi.spyOn(console, level).mockImplementation(() => {})
  activeConsoleSpies.add(spy)
  return spy
}
