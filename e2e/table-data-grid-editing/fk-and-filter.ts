import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  clickFkEllipsis,
  getColumnIndexByName,
  openTableDataTab,
  waitForApp,
  waitForTableDataGrid,
} from '../helpers'
import {
  activateCellEditorByColumnName,
  clickCellByColumnName,
  expectSelectedColumn,
} from './helpers'

const SETTLE_ANIMATION_FRAME_COUNT = 10
const TWO_FILTER_CONDITIONS = 2

export async function assertFkLookupOpensFromEllipsisAndF4(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page, 'orders')

  const grid = await waitForTableDataGrid(page)
  const userIdColumn = await getColumnIndexByName(grid, 'user_id')
  await clickFkEllipsis(page, { colIdx: userIdColumn, rowIdx: 0 })
  await expect(page.getByTestId('fk-lookup-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('fk-lookup-dialog')).not.toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 0, 'user_id')
  await expectSelectedColumn(page, 'table-data-grid', 'user_id')
  await grid.focus()
  await page.keyboard.press('F4')
  await expect(page.getByTestId('fk-lookup-dialog')).toBeVisible({ timeout: APP_READY_MS })
}

export async function assertFkEllipsisOnSelectedCellSkipsInlineEditor(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page, 'orders')

  const grid = await waitForTableDataGrid(page)
  const userIdColumn = await getColumnIndexByName(grid, 'user_id')
  await clickCellByColumnName(grid, 0, 'id')
  await page.keyboard.press('ArrowRight')
  await expectSelectedColumn(page, 'table-data-grid', 'user_id')
  await clickFkEllipsis(page, { colIdx: userIdColumn, rowIdx: 0 })
  await expect(page.getByTestId('fk-lookup-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.evaluate(async (frameCount) => {
    for (let frame = 0; frame < frameCount; frame++) await new Promise(requestAnimationFrame)
  }, SETTLE_ANIMATION_FRAME_COUNT)
  expect(await page.getByTestId('fk-lookup-trigger').count()).toBe(0)
}

export async function assertFkLookupOpensFromInlineEditorTrigger(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page, 'orders')

  const grid = await waitForTableDataGrid(page)
  await activateCellEditorByColumnName(grid, 0, 'user_id')

  const fkTrigger = page.getByTestId('fk-lookup-trigger')
  await expect(fkTrigger).toBeVisible({ timeout: APP_READY_MS })
  await fkTrigger.click()

  await expect(page.getByTestId('fk-lookup-dialog')).toBeVisible({ timeout: APP_READY_MS })
}

export async function assertFilterDialogAddApplyBadgeAndClear(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const filterButton = page.getByTestId('btn-filter')
  await expect(filterButton).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('filter-badge')).not.toBeVisible()

  await filterButton.click()
  await expect(page.getByTestId('filter-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('filter-empty-state')).toBeVisible()

  await page.getByTestId('filter-add-button').first().click()
  await expect(page.getByTestId('filter-row')).toBeVisible({ timeout: APP_READY_MS })
  await expect(page.getByTestId('filter-column-select-0')).toBeVisible()
  await expect(page.getByTestId('filter-operator-select-0')).toBeVisible()
  await expect(page.getByTestId('filter-value-input')).toBeVisible()

  await page.getByTestId('filter-column-select-0').click()
  await page.getByRole('option', { name: 'name', exact: true }).click()
  await page.getByTestId('filter-operator-select-0').click()
  await page.getByRole('option', { name: 'LIKE', exact: true }).click()
  await page.getByTestId('filter-value-input').fill('%Julian%')

  await page.getByTestId('filter-apply-button').click()
  await expect(page.getByTestId('filter-dialog')).not.toBeVisible()

  const badge = page.getByTestId('filter-badge')
  await expect(badge).toBeVisible({ timeout: APP_READY_MS })
  await expect(badge).toHaveText('1')

  await filterButton.click()
  await expect(page.getByTestId('filter-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('filter-add-button').click()
  await expect(page.getByTestId('filter-row')).toHaveCount(TWO_FILTER_CONDITIONS)

  await page.getByTestId('filter-apply-button').click()
  await expect(page.getByTestId('filter-dialog')).not.toBeVisible()
  await expect(badge).toHaveText('2')

  await filterButton.click()
  await expect(page.getByTestId('filter-dialog')).toBeVisible({ timeout: APP_READY_MS })
  await page.getByTestId('filter-clear-all-button').click()
  await page.getByTestId('filter-apply-button').click()
  await expect(page.getByTestId('filter-dialog')).not.toBeVisible()
  await expect(page.getByTestId('filter-badge')).not.toBeVisible()
}
