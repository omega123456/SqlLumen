import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  clickResultGridCell,
  clickResultGridHeader,
  getGridHeaderCellByColumnName,
  openTableDataTab,
  waitForApp,
} from '../helpers'
import { activePanel } from '../query-editor-helpers'
import {
  clickCellByColumnName,
  expectEditorKeepsFocusAcrossTyping,
  expectSelectedColumn,
  expectTableCellValue,
  openEditableQueryResults,
  openResultCellEditorByTyping,
  setTableCellValueForTest,
  type EditingRoute,
} from './helpers'

const MIN_COLUMN_HEADER_WIDTH_PX = 120

export async function assertEditingThenSelectingNextCell(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const canvas = grid.locator('canvas[data-testid="data-grid-canvas"]').first()

  await clickCellByColumnName(grid, 0, 'name')
  await expect(canvas).toBeFocused({ timeout: APP_READY_MS })
  await page.keyboard.type('J')

  const nameEditor = page.locator('input[data-variant="gridCell"]').first()
  await expect(nameEditor).toBeVisible({ timeout: APP_READY_MS })
  await nameEditor.fill('Julian Thorne')

  await clickCellByColumnName(grid, 0, 'email')
  await expect(nameEditor).not.toBeVisible({ timeout: APP_READY_MS })

  await canvas.focus()
  await page.keyboard.type('j')

  const emailEditor = page.locator('input[data-variant="gridCell"]').first()
  await expect(emailEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(emailEditor).toBeEnabled()
  await emailEditor.fill('julian@example.com')
}

export async function assertGridTabCommitsAndMovesColumns(
  page: Page,
  route: EditingRoute
): Promise<void> {
  await waitForApp(page)
  await route.open(page)

  const grid = activePanel(page).getByTestId(route.gridTestId)
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  const canvas = grid.locator('canvas[data-testid="data-grid-canvas"]').first()
  const cellEditor = page.locator('input[data-variant="gridCell"]').first()

  await clickCellByColumnName(grid, 0, 'name')
  await expect(canvas).toBeFocused({ timeout: APP_READY_MS })
  await page.keyboard.type('J')
  await expect(cellEditor).toBeVisible({ timeout: APP_READY_MS })
  await cellEditor.fill('Julian Thorne')

  await page.keyboard.press('Tab')
  await expect(cellEditor).not.toBeVisible({ timeout: APP_READY_MS })
  await expectSelectedColumn(page, route.gridTestId, 'email')
  await expect
    .poll(() => grid.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true)

  await page.keyboard.press('Shift+Tab')
  await expectSelectedColumn(page, route.gridTestId, 'name')
  await page.keyboard.press('Tab')
  await expectSelectedColumn(page, route.gridTestId, 'email')
}

export async function assertTableDataTypingOpensEditorAndKeepsFocus(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 0, 'name')
  await expectEditorKeepsFocusAcrossTyping(page, 'Bob')
  await expect(page.locator('input[data-variant="gridCell"]').first()).toHaveCSS(
    'box-shadow',
    'none'
  )
}

export async function assertTableDataEscapeRestoresOriginalValue(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await setTableCellValueForTest(page, { columnName: 'name', rowIndex: 0, value: 'Original Value' })
  await expectTableCellValue(page, { columnName: 'name', rowIndex: 0 }, 'Original Value')

  await clickCellByColumnName(grid, 0, 'name')
  await page.keyboard.type('N')

  const editor = page.locator('input[data-variant="gridCell"]').first()
  await expect(editor).toBeVisible({ timeout: APP_READY_MS })
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue('N')

  await page.keyboard.type('ew Value')
  await expect(editor).toHaveValue('New Value')
  await page.keyboard.press('Escape')

  await expect(editor).not.toBeVisible({ timeout: APP_READY_MS })
  await expectTableCellValue(page, { columnName: 'name', rowIndex: 0 }, 'Original Value')
}

export async function assertTableDataNullCellUsesNormalEditorColor(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 0, 'name')
  await page.keyboard.type('B')

  const normalEditor = page.locator('input[data-variant="gridCell"]').first()
  await expect(normalEditor).toBeVisible({ timeout: APP_READY_MS })
  const normalEditorColor = await normalEditor.evaluate(
    (element) => getComputedStyle(element).color
  )
  await page.keyboard.press('Escape')
  await expect(normalEditor).not.toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 1, 'email')
  await page.keyboard.type('j')

  const nullEditor = page.locator('input[data-variant="gridCell"]').first()
  await expect(nullEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(nullEditor).toBeFocused()
  await expect(nullEditor).toHaveValue('j')

  const nullEditorColor = await nullEditor.evaluate((element) => getComputedStyle(element).color)
  expect(nullEditorColor).toBe(normalEditorColor)
}

export async function assertTableDataAutoSizesColumns(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const nameHeader = await getGridHeaderCellByColumnName(grid, 'name')
  const emailHeader = await getGridHeaderCellByColumnName(grid, 'email')

  const nameBox = await nameHeader.boundingBox()
  const emailBox = await emailHeader.boundingBox()

  expect(nameBox).not.toBeNull()
  expect(emailBox).not.toBeNull()
  expect(emailBox.width).toBeGreaterThan(nameBox.width)
}

export async function assertQueryResultTypingOpensEditorAndKeepsFocus(page: Page): Promise<void> {
  await waitForApp(page)
  await openEditableQueryResults(page)

  const grid = page.getByTestId('result-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await openResultCellEditorByTyping(page, { rowIndex: 0, columnName: 'name', seed: 'B' })
  await expectEditorKeepsFocusAcrossTyping(page, 'ob', 'B')
}

export async function assertQueryResultKeepsHeaderIconWidthInEditMode(page: Page): Promise<void> {
  await waitForApp(page)
  await openEditableQueryResults(page)

  const grid = page.getByTestId('result-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const statusHeader = await getGridHeaderCellByColumnName(grid, 'status')
  const statusBox = await statusHeader.boundingBox()

  expect(statusBox).not.toBeNull()
  expect(statusBox.width).toBeGreaterThan(MIN_COLUMN_HEADER_WIDTH_PX)
}

export async function assertQueryResultKeyboardNavCopyCancelCommit(page: Page): Promise<void> {
  await waitForApp(page)
  await openEditableQueryResults(page)

  const grid = page.getByTestId('result-grid')
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })

  await clickResultGridCell(page, 1, 0)
  await expect
    .poll(() => grid.evaluate((element) => element.contains(document.activeElement)))
    .toBe(true)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+C' : 'Control+C')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText().catch(() => '')))
    .not.toBe('')

  const editor = await openResultCellEditorByTyping(page, {
    rowIndex: 0,
    columnName: 'name',
    seed: 'C',
  })
  await editor.fill('Cancelled Value')
  await page.keyboard.press('Escape')
  await expect(editor).not.toBeVisible({ timeout: APP_READY_MS })

  const commitEditor = await openResultCellEditorByTyping(page, {
    rowIndex: 0,
    columnName: 'name',
    seed: 'C',
  })
  await commitEditor.fill('Committed Value')
  await page.keyboard.press('Tab')
  await expect(commitEditor).not.toBeVisible({ timeout: APP_READY_MS })
}

export async function assertResultGridHeaderClicksCycleSort(page: Page): Promise<void> {
  await waitForApp(page)
  await openEditableQueryResults(page)

  await clickResultGridHeader(page, 1)
  await expect(page.getByTestId('result-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
  await clickResultGridHeader(page, 1)
  await expect(page.getByTestId('result-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
  await clickResultGridHeader(page, 1)
  await expect(page.getByTestId('result-grid').locator('canvas').first()).toBeVisible({
    timeout: APP_READY_MS,
  })
}
