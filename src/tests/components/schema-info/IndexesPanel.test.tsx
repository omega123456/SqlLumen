import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { IndexesPanel } from '../../../components/schema-info/IndexesPanel'
import type { IndexInfo } from '../../../types/schema'

const SAMPLE_CARDINALITY = 45000

function makeIndex(overrides: Partial<IndexInfo> = {}): IndexInfo {
  return {
    name: 'PRIMARY',
    indexType: 'BTREE',
    cardinality: 1000,
    columns: ['id'],
    isVisible: true,
    isUnique: true,
    ...overrides,
  }
}

describe('IndexesPanel', () => {
  it('renders all indexes', () => {
    const indexes = [
      makeIndex({ name: 'PRIMARY', columns: ['id'] }),
      makeIndex({ name: 'idx_email', isUnique: false, columns: ['email'] }),
    ]

    render(<IndexesPanel indexes={indexes} />)

    expect(screen.getByTestId('indexes-panel')).toBeInTheDocument()
    const rows = screen.getAllByRole('row')
    expect(rows.slice(1).map((row) => row.textContent)).toEqual([
      expect.stringContaining('PRIMARY'),
      expect.stringContaining('idx_email'),
    ])
  })

  it('shows PRIMARY badge', () => {
    const indexes = [makeIndex({ name: 'PRIMARY' })]

    render(<IndexesPanel indexes={indexes} />)

    // The checkmark badge for PRIMARY
    const badge = screen.getByLabelText('Primary key')
    expect(badge).toBeInTheDocument()
    expect(screen.getByText('PRIMARY')).toBeInTheDocument()
  })

  it('shows UNI badge for unique non-primary indexes', () => {
    const indexes = [makeIndex({ name: 'idx_email', isUnique: true })]

    render(<IndexesPanel indexes={indexes} />)

    expect(screen.getByText('UNI')).toBeInTheDocument()
  })

  it('formats cardinality with thousands separator', () => {
    const indexes = [makeIndex({ cardinality: SAMPLE_CARDINALITY })]

    render(<IndexesPanel indexes={indexes} />)

    const cell = screen.getByText(/45/)
    expect(cell).toBeInTheDocument()
    expect(cell.textContent).toBe(Number(SAMPLE_CARDINALITY).toLocaleString())
  })

  it('shows column pills', () => {
    const indexes = [makeIndex({ columns: ['user_id', 'created_at'] })]

    render(<IndexesPanel indexes={indexes} />)

    expect(screen.getByText('user_id')).toBeInTheDocument()
    expect(screen.getByText('created_at')).toBeInTheDocument()
  })

  it('shows dash for null cardinality', () => {
    const indexes = [makeIndex({ cardinality: null })]

    render(<IndexesPanel indexes={indexes} />)

    expect(screen.getAllByText('—').map((cell) => cell.textContent)).toEqual(['—'])
  })
})
