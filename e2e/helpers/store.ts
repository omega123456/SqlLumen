import type { Page } from '@playwright/test'

export type WindowStoreName =
  | '__workspaceStore__'
  | '__queryStore__'
  | '__tableDataStore__'
  | '__connectionStore__'
  | '__settingsStore__'
  | '__toastStore__'
  | '__aiStore__'
  | '__schemaIndexStore__'
  | '__processListStore__'
  | '__objectEditorStore__'
  | '__importDialogStore__'
  | '__tableDesignerStore__'
  | '__aiMemoryStore__'
  | '__updateStore__'

export interface BrowserStoreHandle {
  getState: () => Record<string, unknown>
  setState: (
    patch: Record<string, unknown> | ((state: Record<string, unknown>) => Record<string, unknown>)
  ) => void
}

export async function readWindowStore<TState = Record<string, unknown>>(
  page: Page,
  storeName: WindowStoreName
): Promise<TState> {
  return page.evaluate((name) => {
    const store = window[name]
    if (!store) throw new Error(`Window store ${name} is not available`)
    const isObject = (value: unknown): value is object =>
      value !== null && typeof value === 'object'
    const isOpaqueObject = (value: object): boolean =>
      value instanceof Date || value instanceof RegExp
    const copyEntries = (value: object, seen: WeakSet<object>): Record<string, unknown> => {
      const copy: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(value)) {
        if (typeof entry === 'function') continue
        copy[key] = stripFunctions(entry, seen)
      }
      return copy
    }
    const copyUnseenObject = (value: object, seen: WeakSet<object>): unknown => {
      if (seen.has(value)) return undefined
      seen.add(value)
      try {
        if (Array.isArray(value)) return value.map((item) => stripFunctions(item, seen))
        return copyEntries(value, seen)
      } finally {
        seen.delete(value)
      }
    }
    const stripFunctions = (value: unknown, seen: WeakSet<object>): unknown => {
      if (typeof value === 'function') return undefined
      if (!isObject(value)) return value
      if (isOpaqueObject(value)) return value
      if (value instanceof Set) return Array.from(value)
      if (value instanceof Map) return Object.fromEntries(value.entries())
      return copyUnseenObject(value, seen)
    }
    return stripFunctions(store.getState(), new WeakSet())
  }, storeName) as Promise<TState>
}

export interface CallWindowStoreOptions {
  storeName: WindowStoreName
  action: string
  args?: unknown[]
}

export async function callWindowStore<TResult = void>(
  page: Page,
  options: CallWindowStoreOptions
): Promise<TResult> {
  return page.evaluate(async ({ storeName, action, args }) => {
    const store = window[storeName]
    if (!store) throw new Error(`Window store ${storeName} is not available`)
    const method = store.getState()[action]
    if (typeof method !== 'function') {
      throw new Error(`Action ${action} not found on ${storeName}`)
    }
    return await (method as (...callArgs: unknown[]) => unknown)(...(args ?? []))
  }, options) as Promise<TResult>
}

export async function setWindowStoreState(
  page: Page,
  storeName: WindowStoreName,
  patch: Record<string, unknown>
): Promise<void> {
  await page.evaluate(
    ({ name, nextPatch }) => {
      const store = window[name]
      if (!store) throw new Error(`Window store ${name} is not available`)
      store.setState(nextPatch)
    },
    { name: storeName, nextPatch: patch }
  )
}

export interface MergeWindowStoreOptions {
  storeName: WindowStoreName
  mergeRecords?: Record<string, Record<string, unknown>>
  patch?: Record<string, unknown>
}

export async function mergeWindowStoreState(
  page: Page,
  options: MergeWindowStoreOptions
): Promise<void> {
  await page.evaluate(({ storeName, mergeRecords, patch }) => {
    const store = window[storeName]
    if (!store) throw new Error(`Window store ${storeName} is not available`)
    store.setState((state) => {
      const nextState: Record<string, unknown> = { ...(patch ?? {}) }
      for (const [recordKey, entries] of Object.entries(mergeRecords ?? {})) {
        nextState[recordKey] = {
          ...(state[recordKey] ?? {}),
          ...entries,
        }
      }
      return nextState
    })
  }, options)
}

export interface PatchQueryResultOptions {
  tabId: string
  resultIndex: number
  patch: Record<string, unknown>
}

export async function patchQueryResult(
  page: Page,
  options: PatchQueryResultOptions
): Promise<void> {
  await page.evaluate(({ tabId, resultIndex, patch }) => {
    const store = window.__queryStore__
    if (!store) throw new Error('Window store __queryStore__ is not available')
    store.setState((state) => {
      const tabs = state.tabs as Record<
        string,
        { results: Array<Record<string, unknown>>; [key: string]: unknown }
      >
      const tab = tabs[tabId]
      const updatedResults = tab.results.map((result, index) =>
        index === resultIndex ? { ...result, ...patch } : result
      )
      return {
        tabs: {
          ...tabs,
          [tabId]: {
            ...tab,
            results: updatedResults,
          },
        },
      }
    })
  }, options)
}

export async function mergeWindowSettings(
  page: Page,
  settingsPatch: Record<string, string>
): Promise<void> {
  await mergeWindowStoreState(page, {
    storeName: '__settingsStore__',
    mergeRecords: { settings: settingsPatch },
    patch: { pendingChanges: {} },
  })
}

export async function enableAiViaStore(page: Page): Promise<void> {
  await mergeWindowSettings(page, {
    'ai.enabled': 'true',
    'ai.endpoint': 'http://localhost:11434/v1',
    'ai.model': 'llama3',
    'ai.embeddingModel': 'nomic-embed-text',
  })
}

export async function setWindowGlobal(page: Page, key: string, value: unknown): Promise<void> {
  await page.evaluate(
    ({ propKey, propValue }) => {
      Reflect.set(window, propKey, propValue)
    },
    { propKey: key, propValue: value }
  )
}

export async function deleteWindowGlobal(page: Page, key: string): Promise<void> {
  await page.evaluate((propKey) => {
    Reflect.deleteProperty(window, propKey)
  }, key)
}

export async function dismissAllToasts(page: Page): Promise<void> {
  const { toasts } = await readWindowStore<{ toasts: Array<{ id: string }> }>(
    page,
    '__toastStore__'
  )
  for (const toast of toasts) {
    await callWindowStore(page, {
      storeName: '__toastStore__',
      action: 'dismiss',
      args: [toast.id],
    })
  }
}
