import { expect, type Locator, type Page } from '@playwright/test'
import {
  clickGlideCell,
  clickGlideFkEllipsis,
  clickGlideHeader,
  columnOffset,
  dblClickGlideCell,
  DEFAULT_COLUMN_WIDTH_PX,
  getGlideGridGeometry,
  getGlideGridGeometryFromLocator,
  rowCenterY,
  type GlideGridGeometry,
} from '../glide-grid-helpers'
import { APP_READY_MS } from './constants'
import { readWindowStore } from './store'

const COLUMN_NOT_FOUND_INDEX = -1
const HALF_DIVISOR = 2
const DOUBLE_CLICK_COUNT = 2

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

interface GridPointBox {
  x: number
  y: number
  width: number
  height: number
  boxTopOffset: number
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

export async function getColumnIndexByName(grid: Locator, columnName: string): Promise<number> {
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

export async function waitForGlideGrid(page: Page, testId: string): Promise<Locator> {
  const grid = page.getByTestId(testId)
  await expect(grid).toBeVisible({ timeout: APP_READY_MS })
  await expect(grid.locator('canvas').first()).toBeVisible({ timeout: APP_READY_MS })
  return grid
}

export async function waitForResultGrid(page: Page): Promise<Locator> {
  return waitForGlideGrid(page, 'result-grid')
}

export async function clickResultGridHeader(page: Page, columnIndex: number): Promise<void> {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await clickGlideHeader(page, { testId: 'result-grid', colIdx: columnIndex, geometry: geometry })
}

export async function clickResultGridCell(
  page: Page,
  columnIndex: number,
  rowIndex: number
): Promise<void> {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await clickGlideCell(page, {
    testId: 'result-grid',
    colIdx: columnIndex,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}

export async function activateResultGridCell(
  page: Page,
  columnIndex: number,
  rowIndex: number
): Promise<void> {
  const geometry = await getGlideGridGeometry(page, 'result-grid')
  await dblClickGlideCell(page, {
    testId: 'result-grid',
    colIdx: columnIndex,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}

export async function waitForTableDataGrid(page: Page): Promise<Locator> {
  return waitForGlideGrid(page, 'table-data-grid')
}

export interface TableDataCellTarget {
  colIdx: number
  rowIdx: number
  geometry?: GlideGridGeometry
}

export async function clickTableDataCell(page: Page, target: TableDataCellTarget): Promise<void> {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await clickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function activateTableDataEditor(
  page: Page,
  target: TableDataCellTarget
): Promise<void> {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await dblClickGlideCell(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function clickFkEllipsis(page: Page, target: TableDataCellTarget): Promise<void> {
  const resolvedGeometry = target.geometry ?? (await getGlideGridGeometry(page, 'table-data-grid'))
  await clickGlideFkEllipsis(page, {
    testId: 'table-data-grid',
    colIdx: target.colIdx,
    rowIdx: target.rowIdx,
    geometry: resolvedGeometry,
  })
}

export async function clickFkLookupGridRow(page: Page, rowIndex: number): Promise<void> {
  const geometry = await getGlideGridGeometry(page, 'fk-lookup-grid')
  await clickGlideCell(page, {
    testId: 'fk-lookup-grid',
    colIdx: 0,
    rowIdx: rowIndex,
    geometry: geometry,
  })
}
