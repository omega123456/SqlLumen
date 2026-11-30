import { expect, type Locator, type Page } from '@playwright/test'
import {
  activateResultGridCell,
  APP_READY_MS,
  applySavedWindowRowValues,
  clickResultGridCell,
  getColumnIndexByName,
  getGridCellByColumnName,
  getLoadedWindowRow,
  openTableDataTab,
  POLL_INTERVALS_MS,
  readWindowStore,
} from '../helpers'
import { activePanel, openQueryEditorWithResults } from '../query-editor-helpers'

export const EDIT_MODE_OPTION_COUNT = 2
const MAX_TYPING_OPEN_ATTEMPTS = 2
const TYPING_EDITOR_APPEAR_TIMEOUT_MS = 1_000
const VISIBLE_BOX_TIMEOUT_MS = 500

export type GridTestId = 'table-data-grid' | 'result-grid'

export interface TableCellAddress {
  columnName: string
  rowIndex: number
}

export interface TableCellWrite extends TableCellAddress {
  value: unknown
}

export interface TableDataStoreTabSnapshot {
  view: {
    slot: { columns: Array<{ name: string }> }
    edit: {
      rowIndex: number | null
      state: {
        currentValues: Record<string, unknown>
        modifiedColumns: string[]
      } | null
    }
    selection?: { cell?: { columnKey?: string } | null }
  }
}

export async function readTableCellValue(page: Page, cell: TableCellAddress): Promise<unknown> {
  const tableStore = await readWindowStore<{ tabs: Record<string, TableDataStoreTabSnapshot> }>(
    page,
    '__tableDataStore__'
  )
  for (const [tabId, tab] of Object.entries(tableStore.tabs)) {
    const columnIndex = tab.view.slot.columns.findIndex((column) => column.name === cell.columnName)
    if (columnIndex < 0) continue
    const edit = tab.view.edit
    const isEditedRow = edit.rowIndex === cell.rowIndex
    const isModifiedCell = isEditedRow && edit.state?.modifiedColumns.includes(cell.columnName)
    if (isModifiedCell) return edit.state?.currentValues[cell.columnName]
    const loadedRow = await getLoadedWindowRow(page, {
      tabId: tabId,
      resultIndex: 0,
      position: cell.rowIndex,
    })
    return loadedRow?.row[columnIndex]
  }
  return undefined
}

export async function expectTableCellValue(
  page: Page,
  cell: TableCellAddress,
  expectedValue: unknown
): Promise<void> {
  await expect
    .poll(() => readTableCellValue(page, cell), {
      timeout: APP_READY_MS,
      intervals: POLL_INTERVALS_MS,
    })
    .toBe(expectedValue)
}

export async function setTableCellValueForTest(page: Page, write: TableCellWrite): Promise<void> {
  const tableStore = await readWindowStore<{ tabs: Record<string, TableDataStoreTabSnapshot> }>(
    page,
    '__tableDataStore__'
  )
  for (const [tabId, tab] of Object.entries(tableStore.tabs)) {
    const columnIndex = tab.view.slot.columns.findIndex(
      (column) => column.name === write.columnName
    )
    if (columnIndex < 0) continue
    await applySavedWindowRowValues(page, {
      tabId: tabId,
      resultIndex: 0,
      position: write.rowIndex,
      updates: { [columnIndex]: write.value },
    })
    return
  }
}

export async function selectedColumnOf(page: Page, gridTestId: GridTestId): Promise<string | null> {
  if (gridTestId === 'table-data-grid') {
    const tableStore = await readWindowStore<{
      tabs?: Record<string, TableDataStoreTabSnapshot>
    }>(page, '__tableDataStore__')
    const tabs = Object.values(tableStore.tabs ?? {})
    const selectedTab = tabs.find((tab) => tab?.view?.selection?.cell?.columnKey)
    return selectedTab?.view?.selection?.cell?.columnKey ?? null
  }
  const queryStore = await readWindowStore<{
    tabs?: Record<
      string,
      {
        activeResultIndex?: number
        results?: Array<{ view?: { selection?: { cell?: { columnKey?: string } | null } } }>
      }
    >
  }>(page, '__queryStore__')
  const tabs = Object.values(queryStore.tabs ?? {})
  const selectedCells = tabs.map(
    (tab) => tab?.results?.[tab?.activeResultIndex ?? 0]?.view?.selection?.cell?.columnKey
  )
  return selectedCells.find((columnKey) => columnKey) ?? null
}

export async function expectSelectedColumn(
  page: Page,
  gridTestId: GridTestId,
  columnName: string
): Promise<void> {
  await expect
    .poll(() => selectedColumnOf(page, gridTestId), {
      timeout: APP_READY_MS,
      intervals: POLL_INTERVALS_MS,
    })
    .toBe(columnName)
}

export async function clickResultCellByColumnName(
  page: Page,
  rowIndex: number,
  columnName: string
): Promise<void> {
  const grid = activePanel(page).getByTestId('result-grid')
  const targetColumnIndex = await getColumnIndexByName(grid, columnName)
  await clickResultGridCell(page, targetColumnIndex, rowIndex)
}

export async function openEditableQueryResults(
  page: Page,
  sql = 'SELECT * FROM users;'
): Promise<void> {
  await openQueryEditorWithResults(page, sql)
  const editModeDropdown = activePanel(page).getByTestId('edit-mode-dropdown')
  await expect(editModeDropdown).toBeVisible({ timeout: APP_READY_MS })
  await editModeDropdown.click()
  await expect(page.getByRole('option')).toHaveCount(EDIT_MODE_OPTION_COUNT, {
    timeout: APP_READY_MS,
  })
  await page.getByRole('option').nth(1).click()
  await expect(editModeDropdown).not.toHaveText('Read only', { timeout: APP_READY_MS })
  await expect(activePanel(page).getByTestId('result-grid')).toBeVisible({
    timeout: APP_READY_MS,
  })
}

export const EDITING_ROUTES = [
  {
    name: 'table data',
    gridTestId: 'table-data-grid',
    open: (page: Page) => openTableDataTab(page),
  },
  {
    name: 'query result',
    gridTestId: 'result-grid',
    open: (page: Page) => openEditableQueryResults(page),
  },
] as const

export type EditingRoute = (typeof EDITING_ROUTES)[number]

export const JSON_FORM_ROUTES = [
  {
    name: 'table data',
    open: (page: Page) => openTableDataTab(page, 'json_sample'),
    gridTestId: 'table-data-grid',
    formTestId: 'table-data-form-view',
  },
  {
    name: 'query result',
    open: (page: Page) => openEditableQueryResults(page, 'SELECT * FROM json_sample;'),
    gridTestId: 'result-grid',
    formTestId: 'result-form-view',
  },
] as const

export type JsonFormRoute = (typeof JSON_FORM_ROUTES)[number]

export async function getCellByColumnName(grid: Locator, rowIndex: number, columnName: string) {
  return getGridCellByColumnName(grid, rowIndex, columnName)
}

export async function clickCellByColumnName(
  grid: Locator,
  rowIndex: number,
  columnName: string
): Promise<void> {
  const cell = await getCellByColumnName(grid, rowIndex, columnName)
  await cell.click()
}

export async function activateCellEditorByColumnName(
  grid: Locator,
  rowIndex: number,
  columnName: string
): Promise<void> {
  const cell = await getCellByColumnName(grid, rowIndex, columnName)
  await cell.dblClick()
}

export async function activateResultCellEditorByColumnName(
  page: Page,
  rowIndex: number,
  columnName: string
): Promise<void> {
  const grid = page.getByTestId('result-grid')
  const targetColumnIndex = await getColumnIndexByName(grid, columnName)
  await activateResultGridCell(page, targetColumnIndex, rowIndex)
}

export interface ResultCellTypingTarget {
  rowIndex: number
  columnName: string
  seed: string
}

function resultGridCanvas(page: Page): Locator {
  return activePanel(page).getByTestId('result-grid').locator('canvas').first()
}

function gridCellEditor(page: Page): Locator {
  return page.locator('input[data-variant="gridCell"]').first()
}

async function typeSeedAndAwaitEditor(
  page: Page,
  target: ResultCellTypingTarget
): Promise<boolean> {
  const editor = gridCellEditor(page)
  await clickResultCellByColumnName(page, target.rowIndex, target.columnName)
  await resultGridCanvas(page).focus()
  await page.keyboard.type(target.seed)

  try {
    await expect(editor).toBeVisible({ timeout: TYPING_EDITOR_APPEAR_TIMEOUT_MS })
    await expect(editor).toBeFocused()
    return true
  } catch {
    return false
  }
}

async function resetResultCellEditor(page: Page, target: ResultCellTypingTarget): Promise<void> {
  const editor = gridCellEditor(page)
  await activateResultCellEditorByColumnName(page, target.rowIndex, target.columnName)
  await expect(editor).toBeVisible({ timeout: APP_READY_MS })
  await page.keyboard.press('Escape')
  await expect(editor).not.toBeVisible({ timeout: APP_READY_MS })
  await resultGridCanvas(page).focus()
}

export async function openResultCellEditorByTyping(
  page: Page,
  target: ResultCellTypingTarget
): Promise<Locator> {
  for (let attempt = 0; attempt < MAX_TYPING_OPEN_ATTEMPTS; attempt += 1) {
    if (attempt > 0) {
      await resetResultCellEditor(page, target)
    }

    const opened = await typeSeedAndAwaitEditor(page, target)
    if (opened) {
      return gridCellEditor(page)
    }
  }

  throw new Error(`Failed to open result editor by typing for column ${target.columnName}`)
}

export async function expectEditorKeepsFocusAcrossTyping(
  page: Page,
  text: string,
  initialValue = ''
): Promise<void> {
  const editor = page.locator('input[data-variant="gridCell"]').first()
  let expected = initialValue
  for (const char of text) {
    expected += char
    await page.keyboard.type(char)
    await expect(editor).toBeVisible({ timeout: APP_READY_MS })
    await expect(editor).toBeFocused()
    await expect(editor).toHaveValue(expected)
  }
}

export function glideDropdownCombobox(page: Page): Locator {
  return page.locator('.glide-select [role="combobox"]').first()
}

export async function visibleBox(
  locator: Locator
): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const handle = await locator.elementHandle({ timeout: VISIBLE_BOX_TIMEOUT_MS }).catch(() => null)
  if (!handle) return null
  return handle.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })
}
