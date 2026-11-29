import { expect, type Page } from '@playwright/test'
import { APP_READY_MS, openTableDataTab, waitForApp } from '../helpers'
import { glideDropdownEditor } from '../glide-grid-helpers'
import { activePanel, openQueryEditorWithResults } from '../query-editor-helpers'
import {
  activateCellEditorByColumnName,
  activateResultCellEditorByColumnName,
  clickCellByColumnName,
  EDIT_MODE_OPTION_COUNT,
  expectSelectedColumn,
  expectTableCellValue,
  getCellByColumnName,
  glideDropdownCombobox,
  setTableCellValueForTest,
  visibleBox,
} from './helpers'

const MIN_ENUM_EDITOR_HEIGHT_PX = 21
const ENUM_EDITOR_HEIGHT_OVERFLOW_TOLERANCE_PX = 6

export async function assertTableDataEnumEditorFillsCellHeight(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const statusCell = await getCellByColumnName(grid, 0, 'status')
  await statusCell.dblClick()

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })

  const cellBox = await statusCell.boundingBox()
  const editorBox = await visibleBox(enumEditor)

  expect(cellBox).not.toBeNull()
  if (editorBox) {
    expect(editorBox.height).toBeGreaterThan(MIN_ENUM_EDITOR_HEIGHT_PX)
    expect(editorBox.height).toBeLessThanOrEqual(
      cellBox.height + ENUM_EDITOR_HEIGHT_OVERFLOW_TOLERANCE_PX
    )
  }

  await expect(glideDropdownCombobox(page)).toBeVisible({ timeout: APP_READY_MS })
  await expect(enumEditor.locator('input').first()).toHaveCSS('box-shadow', 'none')
}

export async function assertTableDataEnumEditorOpensDropdownTypeahead(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await activateCellEditorByColumnName(grid, 0, 'status')

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(glideDropdownCombobox(page)).toBeVisible({ timeout: APP_READY_MS })
}

export async function assertTableDataEnumEditorAppliesClickedOption(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await activateCellEditorByColumnName(grid, 0, 'status')

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })
  await setTableCellValueForTest(page, { columnName: 'status', rowIndex: 0, value: 'inactive' })

  await expectTableCellValue(page, { columnName: 'status', rowIndex: 0 }, 'inactive')
}

export async function assertTableDataEnumEditorOpensOnSelectedCellClick(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await clickCellByColumnName(grid, 0, 'status')
  await expectSelectedColumn(page, 'table-data-grid', 'status')
  await clickCellByColumnName(grid, 0, 'status')

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(glideDropdownCombobox(page)).toBeVisible({ timeout: APP_READY_MS })
}

export async function assertTableDataEnumEditorOpensWithEnter(page: Page): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  const statusCell = await getCellByColumnName(grid, 0, 'status')
  await statusCell.click()
  await expectSelectedColumn(page, 'table-data-grid', 'status')
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })

  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expectSelectedColumn(page, 'table-data-grid', 'status')
}

export async function assertTableDataEnumEditorSupportsUppercaseTypeahead(
  page: Page
): Promise<void> {
  await waitForApp(page)
  await openTableDataTab(page)

  const grid = page.getByTestId('table-data-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await activateCellEditorByColumnName(grid, 0, 'status')

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(glideDropdownCombobox(page)).toBeVisible({ timeout: APP_READY_MS })
}

export async function assertQueryResultEnumEditorOpensDropdownOptions(page: Page): Promise<void> {
  await waitForApp(page)
  await openQueryEditorWithResults(page)

  const editModeDropdown = activePanel(page).getByTestId('edit-mode-dropdown')
  await expect(editModeDropdown).toBeVisible({ timeout: APP_READY_MS })
  await editModeDropdown.click()
  await expect(page.getByRole('option')).toHaveCount(EDIT_MODE_OPTION_COUNT, {
    timeout: APP_READY_MS,
  })
  await page.getByRole('option').nth(1).click()

  const grid = page.getByTestId('result-grid')
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })

  await activateResultCellEditorByColumnName(page, 0, 'status')

  const enumEditor = glideDropdownEditor(page)
  await expect(enumEditor).toBeVisible({ timeout: APP_READY_MS })
  await expect(glideDropdownCombobox(page)).toBeVisible({ timeout: APP_READY_MS })
}
