import type { Locator, Page } from '@playwright/test'
import { GLIDE_SCROLLER_SELECTOR } from '../src/components/shared/glide/glide-dom'

export const DEFAULT_COLUMN_WIDTH_PX = 150
export const DEFAULT_GRID_ROW_HEIGHT_PX = 32
const DEFAULT_SCROLL_PADDING_PX = 16
const MAX_SCROLL_ATTEMPTS = 12
const HEADER_CLICK_OFFSET_X = 8
const FK_ELLIPSIS_OFFSET_FROM_RIGHT_PX = 8
const HALF_DIVISOR = 2
const DOUBLE_CLICK_COUNT = 2

export interface GlideGridGeometry {
  headerHeight: number
  rowHeight: number
  rowMarkerWidth: number
  columnWidths: number[]
  scrollLeft: number
  scrollTop: number
  boundingBox: { x: number; y: number; width: number; height: number }
}

export interface GridScrollOffsets {
  scrollLeft: number
  scrollTop: number
}

export interface GlideCellTarget {
  testId: string
  colIdx: number
  rowIdx: number
  geometry: GlideGridGeometry
}

export interface GlideHeaderTarget {
  testId: string
  colIdx: number
  geometry: GlideGridGeometry
}

export interface GlideRowMarkerTarget {
  testId: string
  rowIdx: number
  geometry: GlideGridGeometry
}

export interface ScrollGlideColumnOptions {
  testId: string
  colIdx: number
  padding?: number
}

export function getGridScroller(grid: Locator): Locator {
  return grid.locator(GLIDE_SCROLLER_SELECTOR)
}

export function glideDropdownEditor(page: Page): Locator {
  return page.locator('.glide-select').first()
}

export async function readGridScrollOffsets(grid: Locator): Promise<GridScrollOffsets> {
  return getGridScroller(grid).evaluate((scroller) => ({
    scrollLeft: scroller.scrollLeft,
    scrollTop: scroller.scrollTop,
  }))
}

export async function getGlideGrid(page: Page, testId: string): Promise<Locator> {
  return page.getByTestId(testId)
}

export async function getGlideGridGeometryFromLocator(grid: Locator): Promise<GlideGridGeometry> {
  const scrollOffsets = await readGridScrollOffsets(grid)
  const layout = await grid.evaluate((element, defaultRowHeight) => {
    const host = element as HTMLElement
    const computedStyle = getComputedStyle(document.documentElement)
    const headerHeight =
      Number.parseFloat(computedStyle.getPropertyValue('--spacing-grid-header').trim()) ||
      defaultRowHeight
    const rowHeight =
      Number.parseFloat(computedStyle.getPropertyValue('--spacing-grid-row').trim()) ||
      defaultRowHeight
    const parsedWidths: unknown = JSON.parse(host.dataset.glideColumnWidth ?? '[]')
    const columnWidths = Array.isArray(parsedWidths)
      ? parsedWidths.filter(
          (value): value is number =>
            typeof value === 'number' && Number.isFinite(value) && value > 0
        )
      : []
    const rect = host.getBoundingClientRect()
    return {
      headerHeight: headerHeight,
      rowHeight: rowHeight,
      rowMarkerWidth: Number.parseFloat(host.dataset.rowMarkerWidth ?? '0') || 0,
      columnWidths: columnWidths,
      boundingBox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    }
  }, DEFAULT_GRID_ROW_HEIGHT_PX)
  return { ...layout, ...scrollOffsets }
}

export async function getGlideGridGeometry(page: Page, testId: string): Promise<GlideGridGeometry> {
  const grid = await getGlideGrid(page, testId)
  const box = await grid.boundingBox()
  if (!box) throw new Error(`Glide grid ${testId} has no bounding box`)
  return getGlideGridGeometryFromLocator(grid)
}

export async function scrollGlideColumnIntoView(
  page: Page,
  options: ScrollGlideColumnOptions
): Promise<GlideGridGeometry> {
  const { testId, colIdx, padding = DEFAULT_SCROLL_PADDING_PX } = options

  for (let attempt = 0; attempt < MAX_SCROLL_ATTEMPTS; attempt += 1) {
    const geometry = await getGlideGridGeometry(page, testId)
    const width = geometry.columnWidths[colIdx]
    if (width == null) {
      throw new Error(`Glide grid column index ${colIdx} is out of range`)
    }

    const columnStart = columnOffset(geometry, colIdx)
    const columnEnd = columnStart + width
    const visibleStart = geometry.scrollLeft
    const visibleEnd = geometry.scrollLeft + geometry.boundingBox.width
    const isColumnFullyVisible =
      columnStart >= visibleStart + padding && columnEnd <= visibleEnd - padding

    if (isColumnFullyVisible) {
      return geometry
    }

    const deltaX =
      columnStart < visibleStart + padding
        ? columnStart - (visibleStart + padding)
        : columnEnd - (visibleEnd - padding)

    await page.mouse.move(
      geometry.boundingBox.x + geometry.boundingBox.width / HALF_DIVISOR,
      geometry.boundingBox.y + geometry.headerHeight + geometry.rowHeight / HALF_DIVISOR
    )
    await page.mouse.wheel(deltaX, 0)
  }

  return getGlideGridGeometry(page, testId)
}

export async function getColumnX(gridLocator: Locator, colIndex: number): Promise<number> {
  const geometry = await getGlideGridGeometryFromLocator(gridLocator)
  const width = geometry.columnWidths[colIndex]
  if (width === undefined) {
    throw new Error(`Glide grid column index ${colIndex} is out of range`)
  }
  return columnOffset(geometry, colIndex) + width / HALF_DIVISOR
}

export function columnOffset(geometry: GlideGridGeometry, colIdx: number): number {
  let offset = geometry.rowMarkerWidth
  for (let index = 0; index < colIdx; index += 1) {
    offset += geometry.columnWidths[index] ?? DEFAULT_COLUMN_WIDTH_PX
  }
  return offset
}

export function rowCenterY(geometry: GlideGridGeometry, rowIdx: number): number {
  return (
    geometry.headerHeight -
    geometry.scrollTop +
    rowIdx * geometry.rowHeight +
    geometry.rowHeight / HALF_DIVISOR
  )
}

export function getGlideCellPoint(
  geometry: GlideGridGeometry,
  colIdx: number,
  rowIdx: number
): { x: number; y: number } {
  const width = geometry.columnWidths[colIdx] ?? DEFAULT_COLUMN_WIDTH_PX
  return {
    x: columnOffset(geometry, colIdx) - geometry.scrollLeft + width / HALF_DIVISOR,
    y: rowCenterY(geometry, rowIdx),
  }
}

export function getGlideHeaderPoint(
  geometry: GlideGridGeometry,
  colIdx: number
): { x: number; y: number } {
  return {
    x: columnOffset(geometry, colIdx) - geometry.scrollLeft + HEADER_CLICK_OFFSET_X,
    y: geometry.headerHeight / HALF_DIVISOR,
  }
}

interface ClickPointOptions {
  x: number
  y: number
  clickCount?: number
}

async function clickAt(page: Page, testId: string, point: ClickPointOptions) {
  const grid = await getGlideGrid(page, testId)
  const canvas = grid.locator('canvas[data-testid="data-grid-canvas"]').first()
  await canvas.click({
    position: { x: point.x, y: point.y },
    force: true,
    clickCount: point.clickCount ?? 1,
  })
}

export async function clickGlideCell(page: Page, target: GlideCellTarget): Promise<void> {
  const point = getGlideCellPoint(target.geometry, target.colIdx, target.rowIdx)
  await clickAt(page, target.testId, { x: point.x, y: point.y })
}

export async function dblClickGlideCell(page: Page, target: GlideCellTarget): Promise<void> {
  const point = getGlideCellPoint(target.geometry, target.colIdx, target.rowIdx)
  await clickAt(page, target.testId, {
    x: point.x,
    y: point.y,
    clickCount: DOUBLE_CLICK_COUNT,
  })
}

export async function clickGlideHeader(page: Page, target: GlideHeaderTarget): Promise<void> {
  const point = getGlideHeaderPoint(target.geometry, target.colIdx)
  await clickAt(page, target.testId, { x: point.x, y: point.y })
}

export async function clickGlideRowMarker(page: Page, target: GlideRowMarkerTarget): Promise<void> {
  await clickAt(page, target.testId, {
    x: target.geometry.rowMarkerWidth / HALF_DIVISOR,
    y: rowCenterY(target.geometry, target.rowIdx),
  })
}

export async function clickGlideFkEllipsis(page: Page, target: GlideCellTarget): Promise<void> {
  const width = target.geometry.columnWidths[target.colIdx] ?? 0
  await clickAt(page, target.testId, {
    x:
      columnOffset(target.geometry, target.colIdx) -
      target.geometry.scrollLeft +
      width -
      FK_ELLIPSIS_OFFSET_FROM_RIGHT_PX,
    y: rowCenterY(target.geometry, target.rowIdx),
  })
}
