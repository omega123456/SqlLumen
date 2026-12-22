import type {
  BrowserStoreHandle,
  PlaywrightFixtureRegistry,
  ResultWindowCacheHandle,
  WindowStoreName,
} from './helpers'

type WindowStoreHandles = { [StoreName in WindowStoreName]?: BrowserStoreHandle }

interface TauriInvokeHandle {
  invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>
}

declare global {
  interface Window extends WindowStoreHandles {
    __PLAYWRIGHT_FIXTURE_REGISTRY__?: PlaywrightFixtureRegistry
    __resultWindowCache__?: ResultWindowCacheHandle
    __TAURI_INTERNALS__?: TauriInvokeHandle
  }
}
