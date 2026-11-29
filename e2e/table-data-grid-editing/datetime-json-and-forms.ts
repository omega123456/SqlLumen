import { expect, type Page } from '@playwright/test'
import {
  APP_READY_MS,
  getGridHeaderCellByColumnName,
  openTableDataTab,
  requireBoundingBox,
  waitForApp,
} from '../helpers'
import { activePanel, monacoEditor, openQueryEditorWithResults } from '../query-editor-helpers'
import {
  activateCellEditorByColumnName,
  clickCellByColumnName,
  expectTableCellValue,
  getCellByColumnName,
  readTableCellValue,
  type JsonFormRoute,
} from './helpers'

const MIN_COLUMN_HEADER_WIDTH_PX = 120
const MIN_DATETIME_INPUT_WIDTH_PX = 120
const MIN_DATETIME_INPUT_CELL_RATIO = 0.55
const BLANK_NEW_ROW_INDEX = 4

export async function assertTableDataFkHeaderWidthSurvivesFormSwitch(page: Page): Promise<void> {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  await waitForApp(page)
  await openTableDataTab(page, 'orders')

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const beforeHeader = await getGridHeaderCellByColumnName(grid, 'user_id')
  const beforeBox = await beforeHeader.boundingBox()

  expect(beforeBox).not.toBeNull()
  expect(beforeBox.width).toBeGreaterThan(MIN_COLUMN_HEADER_WIDTH_PX)

  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('table-data-form-view')).toBeVisible({ timeout: APP_READY_MS })

  await page.getByTestId('form-input-user_id').click()
  await page.getByTestId('form-input-status').click()

  await page.getByTestId('view-mode-grid').click()
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const afterHeader = await getGridHeaderCellByColumnName(grid, 'user_id')
  const afterBox = await afterHeader.boundingBox()

  expect(afterBox).not.toBeNull()
  expect(Math.round(afterBox.width)).toBe(Math.round(beforeBox.width))
  expect(pageErrors).toEqual([])
}

export async function assertDatetimeEditorInputWidth(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const createdAtCell = await getCellByColumnName(grid, 0, 'created_at')
  await createdAtCell.dblClick()

  const editorInput = page.locator('input[data-variant="gridCell"]').first()
  const calendarButton = page.getByTestId('grid-calendar-btn')

  await expect(editorInput).toBeVisible({ timeout: APP_READY_MS })
  await expect(calendarButton).toBeVisible({ timeout: APP_READY_MS })

  const cellBox = await requireBoundingBox(createdAtCell, 'created_at cell')
  const inputBox = await requireBoundingBox(editorInput, 'datetime editor input')

  expect(inputBox.width).toBeGreaterThan(MIN_DATETIME_INPUT_WIDTH_PX)
  expect(inputBox.width / cellBox.width).toBeGreaterThan(MIN_DATETIME_INPUT_CELL_RATIO)
}

export async function assertDatetimeEditorAppliesClickedDate(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const createdAtCell = await getCellByColumnName(grid, 0, 'created_at')
  await createdAtCell.dblClick()

  const calendarButton = page.getByTestId('grid-calendar-btn')
  await expect(calendarButton).toBeVisible({ timeout: APP_READY_MS })
  await calendarButton.click()

  const popup = page.getByTestId('date-time-picker-popup')
  await expect(popup).toBeVisible({ timeout: APP_READY_MS })
  await popup
    .locator('.react-datepicker__day:not(.react-datepicker__day--outside-month)')
    .filter({ hasText: /^15$/ })
    .first()
    .click()

  await expect(popup).toBeHidden({ timeout: APP_READY_MS })
  await expectTableCellValue(page, { columnName: 'created_at', rowIndex: 0 }, '2023-11-15 14:30:00')
}

export async function assertCalendarOpensFromNullNewRowAndAppliesDay(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await page.getByTestId('btn-add-row').click()
  await activateCellEditorByColumnName(grid, BLANK_NEW_ROW_INDEX, 'created_at')

  const calendarButton = page.getByTestId('grid-calendar-btn')
  await expect(calendarButton).toBeVisible({ timeout: APP_READY_MS })
  await calendarButton.click()

  const popup = page.getByTestId('date-time-picker-popup')
  await expect(popup).toBeVisible({ timeout: APP_READY_MS })
  await popup
    .locator('.react-datepicker__day:not(.react-datepicker__day--outside-month)')
    .filter({ hasText: /^15$/ })
    .first()
    .click()

  await expect(popup).toBeHidden({ timeout: APP_READY_MS })
  const newRowCreatedAt = { columnName: 'created_at', rowIndex: BLANK_NEW_ROW_INDEX }
  await expect
    .poll(() => readTableCellValue(page, newRowCreatedAt), { timeout: APP_READY_MS })
    .toMatch(/^\d{4}-\d{2}-15 \d{2}:\d{2}:\d{2}$/)
}

export async function assertJsonFormSurvivesSecondSwitchFromGrid(
  page: Page,
  route: JsonFormRoute
): Promise<void> {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  await waitForApp(page)
  await route.open(page)

  const formView = activePanel(page).getByTestId(route.formTestId)
  await activePanel(page).getByTestId('view-mode-form').click()
  await expect(formView).toBeVisible({ timeout: APP_READY_MS })
  await page.getByRole('button', { name: 'Next record' }).click()

  await activePanel(page).getByTestId('view-mode-grid').click()
  await expect(activePanel(page).getByTestId(route.gridTestId)).toBeVisible({
    timeout: APP_READY_MS,
  })

  await activePanel(page).getByTestId('view-mode-form').click()
  await expect(formView).toBeVisible({ timeout: APP_READY_MS })
  await expect(monacoEditor(formView)).toBeVisible({
    timeout: APP_READY_MS,
  })
  expect(pageErrors).toEqual([])
}

export async function assertJsonEditorNullMarkerWithoutOutsideDismissal(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page, 'json_sample')

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 0, 'profile')
  await activateCellEditorByColumnName(grid, 0, 'profile')

  const editor = page.getByTestId('glide-json-editor')
  await expect(editor).toBeVisible({ timeout: APP_READY_MS })

  await editor.getByRole('button', { name: 'NULL' }).click()

  await expect(editor).toBeVisible({ timeout: APP_READY_MS })
  await expect(editor.getByTestId('json-cell-editor-surface')).toHaveText('NULL', {
    timeout: APP_READY_MS,
  })
}

export async function assertQueryResultFormToGridSwitchKeepsHeaderWidths(
  page: Page
): Promise<void> {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => {
    pageErrors.push(error.message)
  })

  await waitForApp(page)
  await openQueryEditorWithResults(page)

  const grid = page.getByTestId('result-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const beforeHeader = await getGridHeaderCellByColumnName(grid, 'status')
  const beforeBox = await beforeHeader.boundingBox()

  expect(beforeBox).not.toBeNull()

  await page.getByTestId('view-mode-form').click()
  await expect(page.getByTestId('result-form-view')).toBeVisible({ timeout: APP_READY_MS })

  await page.getByTestId('form-input-id').click()
  await page.getByTestId('form-input-name').click()

  await page.getByTestId('view-mode-grid').click()
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const afterHeader = await getGridHeaderCellByColumnName(grid, 'status')
  const afterBox = await afterHeader.boundingBox()

  expect(afterBox).not.toBeNull()
  expect(Math.round(afterBox.width)).toBe(Math.round(beforeBox.width))
  expect(pageErrors).toEqual([])
}
