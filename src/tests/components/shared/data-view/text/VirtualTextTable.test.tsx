import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { VirtualTextTable } from '../../../../../components/shared/data-view/text/VirtualTextTable'
import { TextTableLayout } from '../../../../../components/shared/data-view/text-format'
import type { ColumnMeta } from '../../../../../types/schema'
import { ID_INT_COLUMNS } from '../../../../helpers/query-test-utils'

const JSDOM_TEXT_LINE_HEIGHT_PX = 21
const CHARACTER_WIDTH_PX = 8
const VIEWPORT_WIDTH_PX = 800
const LARGE_ROW_COUNT = 5000
const DEEP_SCROLL_ROW = 3000
const MID_SCROLL_ROW = 40
const INITIAL_WINDOW_ROW_COUNT = 96
const WIDE_COLUMN_COUNT = 20
const WIDE_ROW_COUNT = 3
const HORIZONTAL_SCROLL_CHARS = 200
const VISIBLE_CHAR_START = 128
const VISIBLE_CHAR_END = 384

function layoutWithRows(rowCount: number): TextTableLayout {
  const rows = Array.from({ length: rowCount }, (_, rowIndex) => [rowIndex])
  return TextTableLayout.fromRows(ID_INT_COLUMNS, rows)
}

function wideLayout(): TextTableLayout {
  const wideColumns: ColumnMeta[] = Array.from({ length: WIDE_COLUMN_COUNT }, (_, columnIndex) => ({
    name: `column_${columnIndex}`,
    dataType: 'VARCHAR',
  }))
  const wideRows = Array.from({ length: WIDE_ROW_COUNT }, (_, rowIndex) =>
    wideColumns.map((_, columnIndex) => `value_${rowIndex}_${columnIndex}_padding_text`)
  )
  return TextTableLayout.fromRows(wideColumns, wideRows)
}

function scrollTo(scroller: HTMLElement, position: { top: number; left: number }) {
  scroller.scrollTop = position.top
  scroller.scrollLeft = position.left
  fireEvent.scroll(scroller)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('VirtualTextTable', () => {
  it('renders no stale rows when a scrolled table gets a shorter layout', () => {
    const { rerender } = render(
      <VirtualTextTable
        layout={layoutWithRows(LARGE_ROW_COUNT)}
        topSpacing="strip"
        isBusy={false}
      />
    )
    const scroller = screen.getByTestId('text-view-scroller')
    scrollTo(scroller, { top: JSDOM_TEXT_LINE_HEIGHT_PX * DEEP_SCROLL_ROW, left: 0 })
    expect(screen.getAllByTestId('text-view-row')[0]).toHaveTextContent(/^2944/)

    rerender(<VirtualTextTable layout={layoutWithRows(0)} topSpacing="strip" isBusy />)
    expect(screen.queryByTestId('text-view-row')).not.toBeInTheDocument()
    expect(scroller).toHaveAttribute('aria-busy', 'true')
  })

  it('keeps rendered rows in place while the table scrolls', () => {
    render(
      <VirtualTextTable
        layout={layoutWithRows(LARGE_ROW_COUNT)}
        topSpacing="strip"
        isBusy={false}
      />
    )
    const scroller = screen.getByTestId('text-view-scroller')
    const firstRow = screen.getAllByTestId('text-view-row')[0]

    scrollTo(scroller, { top: JSDOM_TEXT_LINE_HEIGHT_PX * MID_SCROLL_ROW, left: 0 })

    const rowsAfterScroll = screen.getAllByTestId('text-view-row')
    expect(rowsAfterScroll[0]).toBe(firstRow)
    expect(firstRow.parentElement).toHaveStyle({ top: '0px' })
    expect(rowsAfterScroll.map((row) => row.textContent?.trim())).toEqual(
      Array.from({ length: INITIAL_WINDOW_ROW_COUNT }, (_, rowIndex) => String(rowIndex))
    )
  })

  it('renders only the visible characters of each line and of the header', () => {
    const layout = wideLayout()
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
      layout.lineLength * CHARACTER_WIDTH_PX
    )
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEWPORT_WIDTH_PX)
    render(<VirtualTextTable layout={layout} topSpacing="strip" isBusy={false} />)

    scrollTo(screen.getByTestId('text-view-scroller'), {
      top: 0,
      left: CHARACTER_WIDTH_PX * HORIZONTAL_SCROLL_CHARS,
    })

    const rowTexts = screen.getAllByTestId('text-view-row').map((row) => row.textContent)
    expect(rowTexts).toEqual(
      Array.from({ length: WIDE_ROW_COUNT }, (_, rowIndex) =>
        layout.rowLine(rowIndex).slice(VISIBLE_CHAR_START, VISIBLE_CHAR_END)
      )
    )
    expect(screen.getByTestId('text-view-header').textContent).toBe(
      layout.headerLine().slice(VISIBLE_CHAR_START, VISIBLE_CHAR_END)
    )
  })
})
