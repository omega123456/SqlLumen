import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  mergeWindowSettings,
  openWorkspaceTab,
  readActiveTabId,
  readWindowStore,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
  waitForSemanticHighlighting,
} from '../helpers'
import { openQueryEditorTab, setActiveQueryContent } from '../query-editor-helpers'
import {
  BOTTOM_PANEL_POLL_INTERVALS_MS,
  DEFAULT_MIN_GRID_HEIGHT_PX,
  MULTI_RESULT_SQL,
} from './setup-helpers'

async function openQueryEditorWithMultiResultsInBottomPanel(page: Page): Promise<void> {
  const tabId = await openQueryEditorTab(page, { waitForMonaco: false })
  await setActiveQueryContent(page, MULTI_RESULT_SQL, tabId)

  await page.getByTestId('toolbar-execute-all').click()

  await expect(page.getByTestId('bottom-panel-tabs')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('bottom-panel-result-tab-0')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await expect(page.getByTestId('bottom-panel-result-tab-2')).toBeVisible({
    timeout: APP_READY_MS,
  })
  await waitForSemanticHighlighting(page)
}

async function readActiveScopedTableTabId(page: Page): Promise<string | null> {
  const queryTabId = await readActiveTabId(page)
  if (!queryTabId) return null
  const queryState = await readWindowStore<{
    tabs: Record<
      string,
      { activeBottomPanelItem?: { type: 'result' } | { type: 'table-data'; tabId: string } }
    >
  }>(page, '__queryStore__')
  const activeBottomPanelItem = queryState.tabs[queryTabId]?.activeBottomPanelItem
  return activeBottomPanelItem?.type === 'table-data' ? activeBottomPanelItem.tabId : null
}

export async function openScopedTableDataBottomPanel(page: Page): Promise<void> {
  await mergeWindowSettings(page, { 'results.tableTabsInBottomPanel': 'true' })
  await openQueryEditorWithMultiResultsInBottomPanel(page)

  const queryTabId = await readActiveTabId(page)
  if (!queryTabId) {
    throw new Error('No active query tab found for scoped table-data screenshot setup')
  }

  await openWorkspaceTab(page, {
    type: 'table-data',
    label: 'users',
    connectionId: SAMPLE_SESSION_ID,
    databaseName: SAMPLE_DATABASE,
    objectName: 'users',
    objectType: 'table',
  })

  await expect(page.getByTestId('bottom-panel-tabs')).toBeVisible({ timeout: APP_READY_MS })
  await expect(
    page
      .getByTestId('bottom-panel-tabs')
      .locator('[data-testid^="bottom-panel-table-tab-"]')
      .first()
  ).toBeVisible({ timeout: APP_READY_MS })
  await expect
    .poll(
      async () => {
        const scopedTableTabId = await readActiveScopedTableTabId(page)
        if (!scopedTableTabId) return false
        const tableDataState = await readWindowStore<{
          tabs: Record<string, { page: { isLoading: boolean }; meta: { columns: Array<unknown> } }>
        }>(page, '__tableDataStore__')
        const tableTabState = tableDataState.tabs[scopedTableTabId]
        const isLoaded = Boolean(tableTabState && !tableTabState.page.isLoading)
        return Boolean(isLoaded && tableTabState.meta.columns.length > 0)
      },
      { timeout: APP_READY_MS, intervals: BOTTOM_PANEL_POLL_INTERVALS_MS }
    )
    .toBe(true)

  const activeTableTabId = await readActiveScopedTableTabId(page)
  if (!activeTableTabId) {
    throw new Error('No active scoped table-data tab found after bottom-panel setup')
  }

  const activeBottomPanelTable = page.locator(
    `[data-testid="query-bottom-panel-table-${activeTableTabId}"]`
  )
  await expect(activeBottomPanelTable.locator('[data-testid="table-data-tab"]')).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export async function expectGridRegionToBeExpanded(
  page: Page,
  gridTestId: 'result-grid' | 'table-data-grid',
  minimumHeight = DEFAULT_MIN_GRID_HEIGHT_PX
): Promise<void> {
  const grid = page.getByTestId(gridTestId)
  const canvas = grid.locator('canvas').first()

  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(canvas).toBeVisible({ timeout: APP_READY_MS })

  await expect
    .poll(
      async () =>
        grid.evaluate((element: HTMLElement, minHeight) => {
          const rect = element.getBoundingClientRect()
          const canvasElement = element.querySelector('canvas')
          const canvasRect = canvasElement?.getBoundingClientRect()

          return {
            clientHeight: element.clientHeight,
            offsetHeight: element.offsetHeight,
            rectHeight: rect.height,
            canvasHeight: canvasRect?.height ?? 0,
            hasCanvas: canvasElement !== null,
            meetsMinimumHeight: rect.height >= minHeight,
          }
        }, minimumHeight),
      { timeout: APP_READY_MS }
    )
    .toEqual(
      expect.objectContaining({
        hasCanvas: true,
        meetsMinimumHeight: true,
      })
    )
}

export async function expectOnlyActiveBottomPanelContentVisible(
  page: Page,
  activeContent: 'result' | 'table-data'
): Promise<void> {
  const resultPanel = page.getByTestId('query-bottom-panel-results')
  const tablePanels = page.locator('[data-testid^="query-bottom-panel-table-"]')

  await expect
    .poll(
      async () => {
        const tablePanelStates = await tablePanels.evaluateAll((nodes) =>
          nodes.map((element) => {
            const rect = element.getBoundingClientRect()

            return {
              hidden: element.hasAttribute('hidden'),
              visible:
                !element.hasAttribute('hidden') &&
                getComputedStyle(element).display !== 'none' &&
                getComputedStyle(element).visibility !== 'hidden' &&
                rect.height > 0,
            }
          })
        )

        return {
          resultHidden: await resultPanel.evaluate((node) => node.hasAttribute('hidden')),
          resultVisible: await resultPanel.isVisible(),
          visibleTablePanels: tablePanelStates.filter((panel) => panel.visible).length,
          hiddenTablePanels: tablePanelStates.filter((panel) => panel.hidden).length,
          tablePanelCount: tablePanelStates.length,
        }
      },
      { timeout: APP_READY_MS }
    )
    .toEqual(
      expect.objectContaining(
        activeContent === 'result'
          ? {
              resultHidden: false,
              resultVisible: true,
              visibleTablePanels: 0,
            }
          : {
              resultHidden: true,
              resultVisible: false,
              visibleTablePanels: 1,
            }
      )
    )
}
