import { expect, type Locator, type Page } from '@playwright/test'
import {
  clickGlideCell,
  clickGlideHeader,
  columnOffset,
  DEFAULT_COLUMN_WIDTH_PX,
  getGlideGridGeometry,
  getGlideGridGeometryFromLocator,
  clickGlideFkEllipsis,
  dblClickGlideCell,
  rowCenterY,
  type GlideGridGeometry,
} from './glide-grid-helpers'

const POLL_INTERVAL_FAST_MS = 100
const POLL_INTERVAL_MEDIUM_MS = 200
const POLL_INTERVAL_SLOW_MS = 300
const COLUMN_NOT_FOUND_INDEX = -1
const HALF_DIVISOR = 2
const DOUBLE_CLICK_COUNT = 2

export const APP_READY_MS = 5_000
export const SAMPLE_SESSION_ID = 'session-playwright-1'
export const SAMPLE_DATABASE = 'ecommerce_db'
export const POLL_INTERVALS_MS = [
  POLL_INTERVAL_FAST_MS,
  POLL_INTERVAL_MEDIUM_MS,
  POLL_INTERVAL_SLOW_MS,
]

const NO_BOX_SHADOW = 'none'
const TRANSPARENT_EMPTY_SHADOW_LAYER = /rgba\(0, 0, 0, 0\) 0px 0px 0px 0px/g
const SHADOW_LAYER_SEPARATOR = /^[, ]+|[, ]+$/g

export type ThemeName = 'light' | 'dark'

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

export interface BoundingBox {
  x: number
  y: number
  width: number
  height: number
}

export async function requireBoundingBox(
  target: { boundingBox: () => Promise<BoundingBox | null> },
  label = 'element'
): Promise<BoundingBox> {
  const box = await target.boundingBox()
  if (!box) {
    throw new Error(`Expected ${label} to have a bounding box`)
  }
  return box
}

export function requireViewportSize(page: Page): { width: number; height: number } {
  const viewport = page.viewportSize()
  if (!viewport) {
    throw new Error('Expected page to have a viewport size')
  }
  return viewport
}

export async function readWindowStore<TState = Record<string, unknown>>(
  page: Page,
  storeName: WindowStoreName
): Promise<TState> {
  return page.evaluate((name) => {
    const store = window[name]
    if (!store) throw new Error(`Window store ${name} is not available`)
    const stripFunctions = (value: unknown, seen: WeakSet<object>): unknown => {
      if (typeof value === 'function') return undefined
      if (value === null || typeof value !== 'object') return value
      if (value instanceof Date || value instanceof RegExp) return value
      if (value instanceof Set) return Array.from(value)
      if (value instanceof Map) return Object.fromEntries(value.entries())
      if (seen.has(value)) return undefined
      seen.add(value)
      try {
        if (Array.isArray(value)) {
          return value.map((item) => stripFunctions(item, seen))
        }
        const copy: Record<string, unknown> = {}
        for (const [key, entry] of Object.entries(value)) {
          if (typeof entry === 'function') continue
          copy[key] = stripFunctions(entry, seen)
        }
        return copy
      } finally {
        seen.delete(value)
      }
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

export async function openWorkspaceTabs(
  page: Page,
  tabs: Array<Record<string, unknown>>
): Promise<void> {
  await page.evaluate((tabsToOpen) => {
    const store = window.__workspaceStore__
    if (!store) throw new Error('Window store __workspaceStore__ is not available')
    const openTab = store.getState().openTab
    if (typeof openTab !== 'function') {
      throw new Error('Action openTab not found on __workspaceStore__')
    }
    for (const tab of tabsToOpen) {
      openTab(tab)
    }
  }, tabs)
}

export async function openWorkspaceTab(page: Page, tab: Record<string, unknown>): Promise<string> {
  await callWindowStore(page, {
    storeName: '__workspaceStore__',
    action: 'openTab',
    args: [tab],
  })
  const ownerConnectionId =
    typeof tab.connectionId === 'string' ? tab.connectionId : SAMPLE_SESSION_ID
  const activeTabId = await readActiveTabId(page, ownerConnectionId)
  if (!activeTabId) throw new Error('No active workspace tab after opening tab')
  return activeTabId
}

export async function readActiveTabId(
  page: Page,
  connectionId = SAMPLE_SESSION_ID
): Promise<string | null> {
  const workspace = await readWindowStore<{ activeTabByConnection: Record<string, string | null> }>(
    page,
    '__workspaceStore__'
  )
  return workspace.activeTabByConnection[connectionId] ?? null
}

export async function enableAiViaStore(page: Page): Promise<void> {
  await mergeWindowSettings(page, {
    'ai.enabled': 'true',
    'ai.endpoint': 'http://localhost:11434/v1',
    'ai.model': 'llama3',
    'ai.embeddingModel': 'nomic-embed-text',
  })
}

export interface OpenTableDataTabOptions {
  objectType?: 'table' | 'view'
  databaseName?: string
  connectionId?: string
}

export async function openTableDataTab(
  page: Page,
  objectName = 'sample_table',
  options: OpenTableDataTabOptions = {}
): Promise<void> {
  const objectType = options.objectType ?? 'table'
  const databaseName = options.databaseName ?? SAMPLE_DATABASE
  const connectionId = options.connectionId ?? SAMPLE_SESSION_ID

  await connectToSample(page)
  await openWorkspaceTab(page, {
    type: 'table-data',
    label: objectName,
    connectionId: connectionId,
    databaseName: databaseName,
    objectName: objectName,
    objectType: objectType,
  })

  await expect(page.getByTestId('table-data-tab')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('table-data-toolbar')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('pagination-page-input')).toHaveValue('1', {
    timeout: APP_READY_MS,
  })
  await expect(page.getByTestId('table-data-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export interface OpenTableDesignerTabOptions {
  objectName?: string
  label?: string
  mode?: 'create' | 'alter'
  databaseName?: string
  connectionId?: string
}

export async function openTableDesignerTab(
  page: Page,
  options: OpenTableDesignerTabOptions = {}
): Promise<void> {
  const objectName = options.objectName ?? 'users'
  const label = options.label ?? objectName
  const mode = options.mode ?? 'alter'
  const databaseName = options.databaseName ?? SAMPLE_DATABASE
  const connectionId = options.connectionId ?? SAMPLE_SESSION_ID

  await connectToSample(page)
  await openWorkspaceTab(page, {
    type: 'table-designer',
    label: label,
    connectionId: connectionId,
    mode: mode,
    databaseName: databaseName,
    objectName: objectName,
  })

  await expect(page.getByTestId('table-designer-tab')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('column-editor')).toBeVisible({ timeout: APP_READY_MS })
}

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

export async function currentTheme(page: Page): Promise<ThemeName> {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  return isDark ? 'dark' : 'light'
}

export async function visibleBoxShadow(locator: Locator): Promise<string> {
  const boxShadow = await locator.evaluate((element) => getComputedStyle(element).boxShadow)
  const visibleLayers = boxShadow
    .replace(TRANSPARENT_EMPTY_SHADOW_LAYER, '')
    .replace(SHADOW_LAYER_SEPARATOR, '')
  return visibleLayers.trim() || NO_BOX_SHADOW
}

interface GridPointHandle {
  click: () => Promise<void>
  dblClick: () => Promise<void>
  boundingBox: () => Promise<{ x: number; y: number; width: number; height: number }>
  locator: (selector: string) => Locator
  getByTestId: (testId: string) => Locator
  getByRole: (
    role: Parameters<Locator['getByRole']>[0],
    options?: Parameters<Locator['getByRole']>[1]
  ) => Locator
  toContainTextTarget: Locator
}

const APP_BOOT_RETRY_INTERVAL_MS = 500

async function bootApp(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'load', timeout: APP_READY_MS })
  await expect(page.getByTestId('app-layout')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('status-bar')).toContainText('Ready', {
    timeout: APP_READY_MS,
  })
  await page.evaluate(() => document.fonts.ready)
}

export async function waitForApp(page: Page) {
  await expect(() => bootApp(page)).toPass({
    intervals: [APP_BOOT_RETRY_INTERVAL_MS],
    timeout: APP_READY_MS,
  })
}

/**
 * Locator for the currently visible (active) connection-workspace root.
 *
 * Retained inactive connection workspaces intentionally duplicate descendant
 * `workspace-tabs` and `workspace-panel` test IDs. Shell-level interactions must
 * scope through this root so duplicated rails do not create ambiguous selectors.
 */
export function activeConnectionWorkspace(page: Page): Locator {
  return page.getByTestId('active-connection-workspace')
}

/** Locator for the active connection's workspace-tabs rail, scoped to the visible root. */
export function activeWorkspaceTabs(page: Page): Locator {
  return activeConnectionWorkspace(page).getByTestId('workspace-tabs')
}

/** Locator for a pinned tab (History, Process list) at the bottom of the active connection's rail. */
export function activePinnedTab(page: Page, type: 'history' | 'processlist'): Locator {
  return activeConnectionWorkspace(page).getByTestId(`workspace-pinned-tab-${type}`)
}

/** Locator for one item of the active connection's tab-group rail, scoped to the visible root. */
export function activeGroupRailItem(page: Page, stackKey: string): Locator {
  return activeConnectionWorkspace(page).getByTestId(`workspace-group-rail-item-${stackKey}`)
}

/** Locator for the active connection's workspace member-tab rail, scoped to the visible root. */
export function activeWorkspaceTabMembers(page: Page): Locator {
  return activeConnectionWorkspace(page).getByTestId('workspace-tab-members')
}

function findColumnIndex(
  columns: Array<{ name?: string }> | undefined,
  normalizedTarget: string
): number {
  return (
    columns?.findIndex((column) => column?.name?.trim().toLowerCase() === normalizedTarget) ??
    COLUMN_NOT_FOUND_INDEX
  )
}

export async function getColumnIndexByName(grid: Locator, columnName: string) {
  const testId = await grid.getAttribute('data-testid')
  const normalizedTarget = columnName.trim().toLowerCase()
  const page = grid.page()

  let headerIndex = COLUMN_NOT_FOUND_INDEX
  if (testId === 'table-data-grid') {
    const tableDataState = await readWindowStore<{
      tabs?: Record<string, { meta?: { columns?: Array<{ name?: string }> } }>
    }>(page, '__tableDataStore__')
    const columns = Object.values(tableDataState.tabs ?? {}).flatMap(
      (tab) => tab?.meta?.columns ?? []
    )
    headerIndex = findColumnIndex(columns, normalizedTarget)
  }

  if (testId === 'result-grid') {
    const queryState = await readWindowStore<{
      tabs?: Record<
        string,
        {
          activeResultIndex?: number
          results?: Array<{ view?: { slot?: { columns?: Array<{ name?: string }> } } }>
        }
      >
    }>(page, '__queryStore__')
    const columns = Object.values(queryState.tabs ?? {}).flatMap((tab) => {
      const activeResultIndex = tab?.activeResultIndex ?? 0
      return tab?.results?.[activeResultIndex]?.view?.slot?.columns ?? []
    })
    headerIndex = findColumnIndex(columns, normalizedTarget)
  }

  if (headerIndex >= 0) return headerIndex
  throw new Error(`Column "${columnName}" not found in Glide grid metadata`)
}

interface GridPointBox {
  x: number
  y: number
  width: number
  height: number
  boxTopOffset: number
}

function makeGridPointHandle(grid: Locator, boxSpec: GridPointBox): GridPointHandle {
  return {
    click: () => grid.click({ position: { x: boxSpec.x, y: boxSpec.y }, force: true }),
    dblClick: () =>
      grid.click({
        position: { x: boxSpec.x, y: boxSpec.y },
        force: true,
        clickCount: DOUBLE_CLICK_COUNT,
      }),
    boundingBox: async () => {
      const box = await grid.boundingBox()
      if (!box) throw new Error('Glide grid is not visible')
      return {
        x: box.x + boxSpec.x - boxSpec.width / HALF_DIVISOR,
        y: box.y + boxSpec.boxTopOffset,
        width: boxSpec.width,
        height: boxSpec.height,
      }
    },
    locator: (selector: string) => grid.locator(selector),
    getByTestId: (testId: string) => grid.getByTestId(testId),
    getByRole: (role, options) => grid.getByRole(role, options),
    toContainTextTarget: grid,
  }
}

export async function getGridCellByColumnName(
  grid: Locator,
  rowIndex: number,
  columnName: string
): Promise<GridPointHandle> {
  const targetColIdx = await getColumnIndexByName(grid, columnName)
  const geometry = await getGlideGridGeometryFromLocator(grid)
  const width = geometry.columnWidths?.[targetColIdx] ?? DEFAULT_COLUMN_WIDTH_PX
  const cellX = columnOffset(geometry, targetColIdx) - geometry.scrollLeft + width / HALF_DIVISOR
  const cellY = rowCenterY(geometry, rowIndex)

  return makeGridPointHandle(grid, {
    x: cellX,
    y: cellY,
    width: width,
    height: geometry.rowHeight,
    boxTopOffset: cellY - geometry.rowHeight / HALF_DIVISOR,
  })
}

export async function getGridHeaderCellByColumnName(
  grid: Locator,
  columnName: string
): Promise<GridPointHandle> {
  const targetColIdx = await getColumnIndexByName(grid, columnName)
  const geometry = await getGlideGridGeometryFromLocator(grid)
  const width = geometry.columnWidths?.[targetColIdx] ?? DEFAULT_COLUMN_WIDTH_PX
  const headerX = columnOffset(geometry, targetColIdx) - geometry.scrollLeft + width / HALF_DIVISOR
  const headerY = geometry.headerHeight / HALF_DIVISOR

  return makeGridPointHandle(grid, {
    x: headerX,
    y: headerY,
    width: width,
    height: geometry.headerHeight,
    boxTopOffset: 0,
  })
}

export async function waitForGlideGrid(page: Page, testId: string) {
  const grid = page.getByTestId(testId)
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })
  return grid
}

export async function waitForResultGrid(page: Page) {
  return waitForGlideGrid(page, 'result-grid')
}

export async function clickResultGridHeader(page: Page, columnIndex: number) {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await clickGlideHeader(page, { testId: 'result-grid', colIdx: columnIndex, geometry: geometry })
}

export async function clickResultGridCell(page: Page, columnIndex: number, rowIndex: number) {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await clickGlideCell(page, {
    testId: 'result-grid',
    colIdx: columnIndex,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}

export async function activateResultGridCell(page: Page, columnIndex: number, rowIndex: number) {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await dblClickGlideCell(page, {
    testId: 'result-grid',
    colIdx: columnIndex,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}

export async function waitForTableDataGrid(page: Page) {
  return waitForGlideGrid(page, 'table-data-grid')
}

export interface TableDataCellTarget {
  colIdx: number
  rowIdx: number
  geometry?: GlideGridGeometry
}

export async function clickTableDataCell(page: Page, target: TableDataCellTarget) {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await clickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function activateTableDataEditor(page: Page, target: TableDataCellTarget) {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await dblClickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function clickFkEllipsis(page: Page, target: TableDataCellTarget) {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await clickGlideFkEllipsis(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function clickFkLookupGridRow(page: Page, rowIndex: number) {
  const geometry = await getGlideGridGeometry(page, 'fk-lookup-grid')
  await clickGlideCell(page, {
    testId: 'fk-lookup-grid',
    colIdx: 0,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}

export interface SavedConnectionsFixture {
  savedConnections: unknown[]
  connectionGroups: unknown[]
}

export async function overrideSavedConnections(page: Page, fixture: SavedConnectionsFixture) {
  await overrideStaticFixture(page, 'savedConnections', fixture.savedConnections)
  await overrideStaticFixture(page, 'connectionGroups', fixture.connectionGroups)
  await callWindowStore(page, {
    storeName: '__connectionStore__',
    action: 'fetchSavedConnections',
  })
}

export async function openConnectionsPage(page: Page) {
  const connectionsPage = page.getByTestId('connections-page')
  if (!(await connectionsPage.isVisible())) {
    await page.getByRole('button', { name: 'Show connections' }).click()
  }
  await expect(connectionsPage).toBeVisible({ timeout: APP_READY_MS })
  await expect(
    connectionsPage.getByRole('button', { name: 'Connect to Sample MySQL' }).first()
  ).toBeVisible({ timeout: APP_READY_MS })
}

export async function openSampleProfile(page: Page) {
  await openConnectionsPage(page)
  await page.getByRole('button', { name: 'Edit Sample MySQL' }).first().click()
  await expect(page.getByTestId('connection-profile')).toBeVisible({ timeout: APP_READY_MS })
}

export async function dismissAllToasts(page: Page) {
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

export async function connectToSample(
  page: Page,
  options: {
    dismissToasts?: boolean
    waitForDatabaseNode?: boolean
  } = {}
) {
  const { dismissToasts = true, waitForDatabaseNode = true } = options

  await openConnectionsPage(page)
  await page.getByRole('button', { name: 'Connect to Sample MySQL' }).first().click()
  await expect(page.getByTestId('connections-page')).toBeHidden({ timeout: APP_READY_MS })
  await expect(page.getByTestId('object-browser')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('status-bar')).toContainText('Connected', { timeout: APP_READY_MS })

  if (waitForDatabaseNode) {
    await expect(
      page.getByTestId('object-browser').getByRole('tree').getByText(SAMPLE_DATABASE)
    ).toBeVisible({
      timeout: APP_READY_MS,
    })
  }

  if (dismissToasts) {
    await dismissAllToasts(page)
  }
}

/** Wait until the visible editor's semantic tokens match its current content. */
export async function waitForSemanticHighlighting(scope: Page | Locator) {
  const visibleEditor = scope.getByTestId('monaco-editor-wrapper').filter({ visible: true }).first()
  await expect(visibleEditor).toHaveAttribute('data-semantic-highlighting', 'ready', {
    timeout: APP_READY_MS,
  })
}
