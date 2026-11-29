import { vi } from 'vitest'

export const VIEWPORT_HEIGHT_PX = 720
export const MEASURED_LONG_OPTION_WIDTH_PX = 263.4

export function cleanUpDropdownTest(): void {
  vi.restoreAllMocks()
}

export const options = [
  { value: '', label: 'None' },
  { value: 'a', label: 'Alpha', description: '--flag=a' },
  { value: 'b', label: 'Beta' },
]
