import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  connectToSample,
  getColumnIndexByName,
  waitForSemanticHighlighting,
  openTableDataTab,
  openWorkspaceTab,
  readWindowStore,
  SAMPLE_DATABASE,
  SAMPLE_SESSION_ID,
} from '../helpers'
import { clickGlideFkEllipsis, getGlideGridGeometry } from '../glide-grid-helpers'
import { resetChromeScrollPositions } from './helpers'
import {
  openBlobViewerFromTableData,
  openProcessListTab,
  openUsersTableDesignerTab,
} from './setup-helpers'
import type { ThemeName } from '../helpers'

export async function captureTableDataGridGridViewData(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page)
  // Wait for the data grid to be rendered with data
  await expect(page.getByTestId('table-data-grid')).toBeVisible({ timeout: APP_READY_MS })
  // Wait for at least one data row to render
  await expect(page.getByTestId('table-data-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('table-data-tab')).toHaveScreenshot(
    `table-data-grid-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureFkLookupDialogOpenDataLoadedOrdersTable(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page, 'orders')
  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })
  await expect
    .poll(
      async () => {
        const tableData = await readWindowStore<{
          tabs: Record<string, { table: { table: string }; meta: { foreignKeys: Array<unknown> } }>
        }>(page, '__tableDataStore__')
        return Object.values(tableData.tabs).some(
          (tab) => tab.table.table === 'orders' && tab.meta.foreignKeys.length > 0
        )
      },
      { timeout: APP_READY_MS }
    )
    .toBe(true)
  const userIdColumn = await getColumnIndexByName(grid, 'user_id')
  const geometry = await getGlideGridGeometry(page, 'table-data-grid')
  await clickGlideFkEllipsis(page, {
    testId: 'table-data-grid',
    colIdx: userIdColumn,
    rowIdx: 0,
    geometry: geometry,
  })
  // Wait for the FK lookup dialog to appear and data to load
  await expect(page.getByTestId('fk-lookup-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('fk-lookup-grid')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('fk-lookup-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
  // Reset scroll positions for stable screenshots
  await resetChromeScrollPositions(page)
  // Full viewport screenshot — dialog is a modal
  await expect(page).toHaveScreenshot(`fk-lookup-dialog-open-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureBlobViewerDialogEditModeImageTabTable(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openBlobViewerFromTableData(page)
  await page.getByTestId('blob-tab-image').click()
  await expect(page.getByTestId('blob-image')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('blob-viewer-dialog')).toHaveScreenshot(
    `blob-viewer-image-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureBaseFormViewViewEditButtonBesideBinary(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page, 'blob_sample')
  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('table-data-form-view')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('btn-blob-view-photo')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('table-data-form-view')).toHaveScreenshot(
    `blob-form-view-edit-button-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureTableDataFormViewFormViewRecord(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page)
  // Switch to form view
  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('table-data-form-view')).toBeVisible({ timeout: APP_READY_MS })
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('table-data-tab')).toHaveScreenshot(
    `table-data-form-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureTableDataToolbarToolbarControls(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openTableDataTab(page)
  await expect(page.getByTestId('btn-clone-row')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('table-data-toolbar')).toHaveScreenshot(
    `table-data-toolbar-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureViewDataTabVIEWBadgeNo(page: Page, theme: ThemeName): Promise<void> {
  await openTableDataTab(page, 'user_stats_view', { objectType: 'view' })
  await expect(page.getByTestId('view-badge')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('table-data-grid')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('table-data-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('table-data-tab')).toHaveScreenshot(`view-data-tab-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureTableDesignerTabColumnsView(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await openUsersTableDesignerTab(page)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('table-designer-tab')).toHaveScreenshot(
    `table-designer-columns-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureFilterDialogConditions(page: Page, theme: ThemeName): Promise<void> {
  await openTableDataTab(page)
  // Open filter dialog
  await page.getByTestId('btn-filter').click()
  await expect(page.getByTestId('filter-dialog')).toBeVisible({ timeout: APP_READY_MS })

  // Add a condition
  await page.getByTestId('filter-add-button').first().click()
  await expect(page.getByTestId('filter-row')).toBeVisible({ timeout: APP_READY_MS })

  // Set values for the condition
  await page.getByTestId('filter-column-select-0').click()
  await page.getByRole('option', { name: 'name', exact: true }).click()
  await page.getByTestId('filter-operator-select-0').click()
  await page.getByRole('option', { name: 'LIKE', exact: true }).click()
  await page.getByTestId('filter-value-input').fill('%test%')

  // Blur any focused input for stable screenshot
  await page.evaluate(() => {
    const el = document.activeElement
    if (el && el instanceof HTMLElement) el.blur()
  })

  // Reset scroll positions for stable screenshots
  await resetChromeScrollPositions(page)

  // Full viewport screenshot — dialog with condition rows
  await expect(page).toHaveScreenshot(`filter-dialog-with-conditions-${theme}.png`, {
    animations: 'disabled',
  })
}

export async function captureObjectEditorTabAlterModeProcedureDDL(
  page: Page,
  theme: ThemeName
): Promise<void> {
  await connectToSample(page)

  // Open an object-editor tab in alter mode via the workspace store
  await openWorkspaceTab(page, {
    type: 'object-editor',
    label: 'Stored Procedure: sp_get_orders',
    connectionId: SAMPLE_SESSION_ID,
    databaseName: SAMPLE_DATABASE,
    objectName: 'sp_get_orders',
    objectType: 'procedure',
    mode: 'alter',
  })

  await expect(page.getByTestId('object-editor-tab')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('object-editor-toolbar')).toBeVisible({ timeout: APP_READY_MS })
  // Wait for DDL to load (alter mode fetches from mock)
  await expect(page.getByTestId('object-editor-tab')).toContainText('CREATE PROCEDURE', {
    timeout: APP_READY_MS,
  })
  await waitForSemanticHighlighting(page.getByTestId('object-editor-tab'))

  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('object-editor-tab')).toHaveScreenshot(
    `object-editor-alter-procedure-${theme}.png`,
    { animations: 'disabled' }
  )
}

export async function captureProcessListTabGridData(page: Page, theme: ThemeName): Promise<void> {
  await openProcessListTab(page)
  await resetChromeScrollPositions(page)
  await expect(page.getByTestId('processlist-grid-view')).toHaveScreenshot(
    `processlist-grid-${theme}.png`,
    { animations: 'disabled' }
  )
}
