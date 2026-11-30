import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatsRow } from '../../../components/schema-info/StatsRow'
import type { TableMetadata } from '../../../types/schema'
import { BYTES_PER_GIGABYTE, BYTES_PER_MEGABYTE } from '../../../lib/units'
import {
  SMALL_INDEX_BYTES,
  SMALL_TABLE_ROWS,
  STATS_ROW_DEFAULT_METADATA,
} from './schema-info.fixtures'

const SAMPLE_TABLE_ROWS = 45000
const SAMPLE_COLUMN_COUNT = 12
const EIGHT_KILOBYTES = 8192

function makeMetadata(overrides: Partial<TableMetadata> = {}): TableMetadata {
  return {
    ...STATS_ROW_DEFAULT_METADATA,
    ...overrides,
  }
}

describe('StatsRow', () => {
  it('renders three elevated stat cards', () => {
    const { container } = render(<StatsRow metadata={makeMetadata()} />)

    expect(
      Array.from(container.querySelectorAll('[data-variant="bordered"]')).map(
        (card) => card.textContent
      )
    ).toEqual([
      expect.stringContaining('Total rows'),
      expect.stringContaining('Storage engine'),
      expect.stringContaining('Index size'),
    ])
  })

  it('shows formatted row count', () => {
    render(<StatsRow metadata={makeMetadata({ tableRows: SAMPLE_TABLE_ROWS })} />)

    expect(screen.getByTestId('stats-row')).toBeInTheDocument()
    expect(screen.getByText(Number(SAMPLE_TABLE_ROWS).toLocaleString())).toBeInTheDocument()
  })

  it('shows engine', () => {
    render(<StatsRow metadata={makeMetadata({ engine: 'InnoDB' })} />)

    expect(screen.getByText('InnoDB')).toBeInTheDocument()
  })

  it('shows formatted index size in KB', () => {
    render(<StatsRow metadata={makeMetadata({ indexLength: EIGHT_KILOBYTES })} />)

    expect(screen.getByText('8.0 KB')).toBeInTheDocument()
  })

  it('shows formatted index size in MB', () => {
    render(<StatsRow metadata={makeMetadata({ indexLength: BYTES_PER_MEGABYTE })} />)

    expect(screen.getByText('1.0 MB')).toBeInTheDocument()
  })

  it('shows formatted index size in GB', () => {
    render(<StatsRow metadata={makeMetadata({ indexLength: BYTES_PER_GIGABYTE })} />)

    expect(screen.getByText('1.0 GB')).toBeInTheDocument()
  })

  it('shows formatted index size in B for small values', () => {
    render(<StatsRow metadata={makeMetadata({ indexLength: SMALL_INDEX_BYTES })} />)

    expect(screen.getByText('512 B')).toBeInTheDocument()
  })

  it('renders all three stat cards', () => {
    render(<StatsRow metadata={makeMetadata()} />)

    expect(screen.getByText('Total rows')).toBeInTheDocument()
    expect(screen.getByText('Storage engine')).toBeInTheDocument()
    expect(screen.getByText('Index size')).toBeInTheDocument()
  })

  it('renders column count card next to row count when columnCount is set', () => {
    const { container } = render(
      <StatsRow
        metadata={makeMetadata({ tableRows: SMALL_TABLE_ROWS })}
        columnCount={SAMPLE_COLUMN_COUNT}
      />
    )

    expect(screen.getByTestId('stats-columns-card')).toBeInTheDocument()
    expect(screen.getByText('Columns')).toBeInTheDocument()
    expect(screen.getByText(Number(SAMPLE_COLUMN_COUNT).toLocaleString())).toBeInTheDocument()
    expect(
      Array.from(container.querySelectorAll('[data-variant="bordered"]')).map(
        (card) => card.textContent
      )
    ).toEqual([
      expect.stringContaining('Total rows'),
      expect.stringContaining('Columns'),
      expect.stringContaining('Storage engine'),
      expect.stringContaining('Index size'),
    ])
  })
})
