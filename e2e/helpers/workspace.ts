import { expect, type Locator, type Page } from '@playwright/test'
import { APP_READY_MS, SAMPLE_DATABASE, SAMPLE_SESSION_ID } from './constants'
import { connectToSample } from './navigation'
import { callWindowStore, readWindowStore } from './store'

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

export function activeConnectionWorkspace(page: Page): Locator {
  return page.getByTestId('active-connection-workspace')
}

export function activeWorkspaceTabs(page: Page): Locator {
  return activeConnectionWorkspace(page).getByTestId('workspace-tabs')
}

export function activePinnedTab(page: Page, type: 'history' | 'processlist'): Locator {
  return activeConnectionWorkspace(page).getByTestId(`workspace-pinned-tab-${type}`)
}

export function activeGroupRailItem(page: Page, stackKey: string): Locator {
  return activeConnectionWorkspace(page).getByTestId(`workspace-group-rail-item-${stackKey}`)
}

export function activeWorkspaceTabMembers(page: Page): Locator {
  return activeConnectionWorkspace(page).getByTestId('workspace-tab-members')
}
