export interface TauriInternalsStub {
  transformCallback?: (callback: unknown, once?: boolean) => string
  metadata?: unknown
}

export interface TauriOsPluginInternalsStub {
  platform?: string
}

export type TauriTestWindow = Omit<
  Window,
  '__TAURI_INTERNALS__' | '__TAURI_OS_PLUGIN_INTERNALS__'
> & {
  __TAURI_INTERNALS__?: TauriInternalsStub
  __TAURI_OS_PLUGIN_INTERNALS__?: TauriOsPluginInternalsStub
}

export type TauriWindowKey = '__TAURI_INTERNALS__' | '__TAURI_OS_PLUGIN_INTERNALS__'

export interface CapturedWindowProperty<Key extends TauriWindowKey> {
  existed: boolean
  value: TauriTestWindow[Key]
}

export function tauriTestWindow(): TauriTestWindow {
  return window as unknown as TauriTestWindow
}

export function captureWindowProperty<Key extends TauriWindowKey>(
  key: Key
): CapturedWindowProperty<Key> {
  const target = tauriTestWindow()
  return {
    existed: Object.prototype.hasOwnProperty.call(target, key),
    value: target[key],
  }
}

export function restoreWindowProperty<Key extends TauriWindowKey>(
  key: Key,
  snapshot: CapturedWindowProperty<Key>
): void {
  const target = tauriTestWindow()
  if (snapshot.existed) {
    target[key] = snapshot.value
    return
  }
  delete target[key]
}

export function withoutTauriInternals<Result>(run: () => Result): Result {
  const snapshot = captureWindowProperty('__TAURI_INTERNALS__')
  delete tauriTestWindow().__TAURI_INTERNALS__
  try {
    return run()
  } finally {
    restoreWindowProperty('__TAURI_INTERNALS__', snapshot)
  }
}
