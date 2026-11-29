import { vi } from 'vitest'

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

interface MatchMediaListeners {
  onAdd?: ReturnType<typeof vi.fn>
  onRemove?: ReturnType<typeof vi.fn>
}

export function installMatchMedia(prefersDark: boolean, listeners: MatchMediaListeners = {}): void {
  const addListener = listeners.onAdd ?? vi.fn()
  const removeListener = listeners.onRemove ?? vi.fn()
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === DARK_SCHEME_QUERY ? prefersDark : !prefersDark,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: addListener,
      removeEventListener: removeListener,
      dispatchEvent: vi.fn(),
    })),
  })
}

export function setupMatchMedia(prefersDark: boolean): void {
  installMatchMedia(prefersDark)
}

export function setupMatchMediaWithListeners(
  prefersDark: boolean,
  onAdd: ReturnType<typeof vi.fn>,
  onRemove: ReturnType<typeof vi.fn>
): void {
  installMatchMedia(prefersDark, { onAdd: onAdd, onRemove: onRemove })
}
