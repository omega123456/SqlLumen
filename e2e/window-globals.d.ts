import type {
  BrowserStoreHandle,
  PlaywrightFixtureRegistry,
  ResultWindowCacheHandle,
  WindowStoreName,
} from './helpers'

type WindowStoreHandles = { [StoreName in WindowStoreName]?: BrowserStoreHandle }

declare global {
  interface Window extends WindowStoreHandles {
    __PLAYWRIGHT_FIXTURE_REGISTRY__?: PlaywrightFixtureRegistry
    __resultWindowCache__?: ResultWindowCacheHandle
  }
}
