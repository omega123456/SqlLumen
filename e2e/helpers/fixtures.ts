import type { Page } from '@playwright/test'
import { callWindowStore } from './store'

export interface PlaywrightFixtureRegistry {
  overrideStaticFixture: (key: string, data: unknown) => void
  getStaticFixture: (key: string) => unknown
  overrideFixture: (domain: string, key: string, data: unknown) => void
  resetFixtureOverrides: () => void
  getResultWindowRequests: () => Array<{ offset: number }>
}

export async function getStaticFixture<T = unknown>(page: Page, name: string): Promise<T> {
  return page.evaluate((fixtureName) => {
    const registry = window.__PLAYWRIGHT_FIXTURE_REGISTRY__
    if (!registry) throw new Error('Playwright fixture registry is not available')
    return registry.getStaticFixture(fixtureName)
  }, name) as Promise<T>
}

export async function overrideStaticFixture(
  page: Page,
  name: string,
  value: unknown
): Promise<void> {
  await page.evaluate(
    ({ fixtureName, fixtureValue }) => {
      const registry = window.__PLAYWRIGHT_FIXTURE_REGISTRY__
      registry?.overrideStaticFixture(fixtureName, fixtureValue)
    },
    { fixtureName: name, fixtureValue: value }
  )
}

export interface FixtureOverrideEntry {
  domain: string
  key: string
  data: unknown
}

export interface ApplyFixtureOverridesOptions {
  reset?: boolean
  overrides: FixtureOverrideEntry[]
}

export async function applyFixtureOverrides(
  page: Page,
  options: ApplyFixtureOverridesOptions
): Promise<void> {
  await page.evaluate((fixtureOptions) => {
    const registry = window.__PLAYWRIGHT_FIXTURE_REGISTRY__
    if (!registry) throw new Error('Playwright fixture registry is not available')
    if (fixtureOptions.reset) {
      registry.resetFixtureOverrides()
    }
    for (const override of fixtureOptions.overrides) {
      registry.overrideFixture(override.domain, override.key, override.data)
    }
  }, options)
}

export interface FixtureOverrideOptions extends FixtureOverrideEntry {
  resetFirst?: boolean
}

export async function overrideFixture(page: Page, options: FixtureOverrideOptions): Promise<void> {
  await applyFixtureOverrides(page, {
    reset: options.resetFirst,
    overrides: [{ domain: options.domain, key: options.key, data: options.data }],
  })
}

export async function getResultWindowRequests(page: Page): Promise<Array<{ offset: number }>> {
  return page.evaluate(() => {
    const registry = window.__PLAYWRIGHT_FIXTURE_REGISTRY__
    if (!registry) throw new Error('Playwright fixture registry is not available')
    return registry.getResultWindowRequests()
  })
}

export interface ResultWindowCacheHandle {
  getLoadedRow: (
    tabId: string,
    resultIndex: number,
    position: number
  ) => { row: unknown[]; baseIndex: number } | undefined
  getResultSurface: (tabId: string, resultIndex: number) => { slot: { queryId: string } }
  applySavedRowValues: (values: {
    tabId: string
    resultIndex: number
    queryId: string
    baseIndex: number
    updates: Record<number, unknown>
  }) => void
}

export interface WindowRowLookup {
  tabId: string
  resultIndex: number
  position: number
}

export async function getLoadedWindowRow(
  page: Page,
  lookup: WindowRowLookup
): Promise<{ row: unknown[]; baseIndex: number } | undefined> {
  return page.evaluate(({ tabId, resultIndex, position }) => {
    const windowCache = window.__resultWindowCache__
    return windowCache?.getLoadedRow(tabId, resultIndex, position)
  }, lookup)
}

export interface SavedWindowRowUpdate {
  tabId: string
  resultIndex: number
  position: number
  updates: Record<number, unknown>
}

export async function applySavedWindowRowValues(
  page: Page,
  update: SavedWindowRowUpdate
): Promise<void> {
  await page.evaluate(({ tabId, resultIndex, position, updates }) => {
    const windowCache = window.__resultWindowCache__
    if (!windowCache) throw new Error('Window cache __resultWindowCache__ is not available')
    const loadedRow = windowCache.getLoadedRow(tabId, resultIndex, position)
    if (!loadedRow) throw new Error(`Loaded row at position ${position} not found`)
    windowCache.applySavedRowValues({
      tabId: tabId,
      resultIndex: resultIndex,
      queryId: windowCache.getResultSurface(tabId, resultIndex).slot.queryId,
      baseIndex: loadedRow.baseIndex,
      updates: updates,
    })
  }, update)
}

export interface SavedConnectionsFixture {
  savedConnections: unknown[]
  connectionGroups: unknown[]
}

export async function overrideSavedConnections(
  page: Page,
  fixture: SavedConnectionsFixture
): Promise<void> {
  await overrideStaticFixture(page, 'savedConnections', fixture.savedConnections)
  await overrideStaticFixture(page, 'connectionGroups', fixture.connectionGroups)
  await callWindowStore(page, {
    storeName: '__connectionStore__',
    action: 'fetchSavedConnections',
  })
}
