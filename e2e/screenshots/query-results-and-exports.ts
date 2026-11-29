import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  callWindowStore,
  dismissAllToasts,
  getColumnIndexByName,
  getGridCellByColumnName,
  readActiveTabId,
  setWindowGlobal,
} from '../helpers'
import {
  clickGlideCell,
  dblClickGlideCell,
  getGlideGridGeometry,
  glideDropdownEditor,
} from '../glide-grid-helpers'
import { openQueryEditorWithResults } from '../query-editor-helpers'
import { getUnionClip, resetChromeScrollPositions } from './helpers'
import { openQueryEditorWithMultiResults, enableQueryResultEditMode } from './setup-helpers'
import {
  openScopedTableDataBottomPanel,
  expectGridRegionToBeExpanded,
  expectOnlyActiveBottomPanelContentVisible,
} from './bottom-panel-helpers'
import type { ThemeName } from '../helpers'

const COMBINED_BOTTOM_PANEL_MIN_GRID_HEIGHT_PX = 80

export async function captureFullAppLayoutQueryEditorResults(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithResults(page, undefined, { waitForMonaco: false })
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('app-layout')).toHaveScreenshot(
    `app-full-layout-query-editor-results-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureInfoBarResultPanelQueryError(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithResults(page)
  await setWindowGlobal(page, '__mockQueryError__', true)
  await page.keyboard.press('F9')
  await expect(page.getByTestId('result-error')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('result-panel')).toHaveScreenshot(
    `infobar-result-panel-error-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureResultFormViewFormViewEditModeEditable(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithResults(page)
  await enableQueryResultEditMode(page)

  // Switch to form view
  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('result-form-view')).toBeVisible({ timeout: APP_READY_MS })

  // Click on an editable field to start editing the row
  const editableInput = page.getByTestId('form-input-name')
  await expect(editableInput).toBeVisible({ timeout: APP_READY_MS })
  await editableInput.click()

  // Wait for save/discard buttons to appear (always visible in edit mode)
  await expect(page.getByTestId('btn-form-save')).toBeVisible({ timeout: APP_READY_MS })

  await expect(page.getByTestId('result-form-view')).toHaveScreenshot(
    `result-form-view-edit-mode-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureResultTextViewTextView(page: Page, theme: ThemeName): Promise<void> {
  await openQueryEditorWithResults(page)
  // Switch to text view
  await page.getByTestId('view-mode-text').click()
  await expect(page.getByTestId('result-text-view')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('result-text-view')).toHaveScreenshot(
    `result-text-view-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureExportDialogOpen(page: Page, theme: ThemeName): Promise<void> {
  await openQueryEditorWithResults(page)
  // Click the Export button
  await page.getByTestId('export-button').click()
  await expect(page.getByTestId('export-dialog-panel')).toBeVisible({ timeout: APP_READY_MS })
  await dismissAllToasts(page)
  await page.getByTestId('export-file-path-input').fill('/tmp/playwright-export.csv')
  // Reset scroll positions for stable screenshots
  await page.getByTestId('object-browser-scroll').evaluate((el) => {
    el.scrollTop = 0
  })
  await page.evaluate(() => {
    window.scrollTo(0, 0)
  })
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })
  await page.mouse.move(0, 0)
  // Screenshot the dialog panel rather than the backdrop wrapper to avoid background drift.
  await expect(page.getByTestId('export-dialog-panel')).toHaveScreenshot(
    `export-dialog-${theme}.png`,
    {
      animations: 'disabled',
    }
  )
}

export async function captureResultGridViewEnumDropdownOpen(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithResults(page)
  await enableQueryResultEditMode(page)

  const grid = page.getByTestId('result-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })

  const statusColIdx = await getColumnIndexByName(grid, 'status')
  const statusCell = await getGridCellByColumnName(grid, 0, 'status')
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await clickGlideCell(page, {
    testId: 'result-grid',
    colIdx: statusColIdx,
    rowIdx: 0,
    geometry: geometry,
  })
  await dblClickGlideCell(page, {
    testId: 'result-grid',
    colIdx: statusColIdx,
    rowIdx: 0,
    geometry: geometry,
  })

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })

  const clip = await getUnionClip(page, [statusCell, enumEditor])
  expect(await page.screenshot({ animations: 'disabled', clip: clip })).toMatchSnapshot(
    `result-grid-enum-dropdown-open-${theme}.png`
  )
}

export async function captureResultToolbarFilterActiveQueryResult(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithResults(page)

  // Inject a filterModel into the active query result via the query store
  const activeTabId = await readActiveTabId(page)
  if (!activeTabId) throw new Error('No active query tab found')
  await callWindowStore(page, {
    storeName: '__queryStore__',
    action: 'applyQueryFilters',
    args: [
      { route: 'query', tabId: activeTabId, resultIndex: 0 },
      [{ column: 'name', operator: '==', value: 'Alice' }],
    ],
  })

  // Wait for filter badge to appear
  await expect(page.getByTestId('filter-badge')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('btn-clear-filter')).toBeVisible({ timeout: APP_READY_MS })

  await expect(page.getByTestId('result-toolbar')).toHaveScreenshot(
    `result-toolbar-filter-active-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureMultiResultTabs3ResultTabs(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openQueryEditorWithMultiResults(page)
  // Active tab should be Result 1 (index 0)
  await expect(page.getByTestId('result-tab-0')).toHaveAttribute('aria-selected', 'true')
  // Screenshot the result panel showing the tab strip with grid view
  await expect(page.getByTestId('result-panel')).toHaveScreenshot(
    `multi-result-tabs-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureQueryEditorTabCombinedBottomPanelResultsScoped(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openScopedTableDataBottomPanel(page)
  const activeResultTab = page.getByTestId('bottom-panel-tabs').getByRole('tab', {
    name: /result 1/i,
  })
  await activeResultTab.click()
  await expect(activeResultTab).toHaveAttribute('aria-selected', 'true')
  await expectOnlyActiveBottomPanelContentVisible(page, 'result')
  // The workspace stack rail + member tab row, the BottomPanelTabs strip, and the ResultToolbar
  // together consume most of the vertical space, leaving ~88px for the grid at the 720px
  // viewport — below the default 120px minimum. Assert it is still meaningfully expanded.
  await expectGridRegionToBeExpanded(page, 'result-grid', COMBINED_BOTTOM_PANEL_MIN_GRID_HEIGHT_PX)

  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('query-editor-tab')).toHaveScreenshot(
    `query-editor-bottom-panel-combined-${theme}.png`,
    { animations: 'disabled' }
  )
}
