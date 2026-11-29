import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HistoryDetailPanel } from '../../../components/history/HistoryDetailPanel'
import type { HistoryEntry } from '../../../types/schema'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

function makeHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    databaseName: TEST_DATABASE,
    sqlText: 'SELECT * FROM users',
    timestamp: '2025-06-15T10:30:00Z',
    durationMs: 42,
    rowCount: 10,
    affectedRows: 0,
    success: true,
    errorMessage: null,
    ...overrides,
  }
}

describe('HistoryDetailPanel', () => {
  it('renders empty state when entry is null', () => {
    render(<HistoryDetailPanel entry={null} onOpenInEditor={vi.fn()} />)

    expect(screen.getByTestId('history-detail-empty')).toBeInTheDocument()
    expect(screen.getByText('Select a query to see its details')).toBeInTheDocument()
  })

  it('renders entry data when entry is provided', () => {
    const entry = makeHistoryEntry({
      sqlText: 'SELECT * FROM orders',
      durationMs: 125,
      rowCount: 50,
    })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.queryByTestId('history-detail-empty')).not.toBeInTheDocument()
    expect(screen.getByTestId('history-detail-panel').querySelector('pre')).toHaveTextContent(
      'SELECT * FROM orders'
    )
    expect(screen.getByText('125 ms')).toBeInTheDocument()
    expect(screen.getByText('50 rows')).toBeInTheDocument()
    expect(screen.getByText(TEST_DATABASE)).toBeInTheDocument()
  })

  it('shows correct status icon for success', () => {
    const entry = makeHistoryEntry({ success: true })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.getByText('Succeeded')).toBeInTheDocument()
  })

  it('shows correct status icon for failure', () => {
    const entry = makeHistoryEntry({
      success: false,
      errorMessage: 'Syntax error near SELECT',
    })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.getByText('Syntax error near SELECT')).toBeInTheDocument()
    expect(screen.getByText('Failed')).toBeInTheDocument()
    expect(screen.queryByText('Succeeded')).not.toBeInTheDocument()
  })

  it('shows "Error" when errorMessage is null but success is false', () => {
    const entry = makeHistoryEntry({ success: false, errorMessage: null })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.getByText('Error')).toBeInTheDocument()
  })

  it('"Open in editor" button calls onOpenInEditor', async () => {
    const user = userEvent.setup()
    const onOpenInEditor = vi.fn()
    const entry = makeHistoryEntry()

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={onOpenInEditor} />)

    await user.click(screen.getByTestId('history-open-in-editor'))
    expect(onOpenInEditor).toHaveBeenCalledWith(entry)
  })

  it('shows em-dash for null duration', () => {
    const entry = makeHistoryEntry({ durationMs: null })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.getByText('Duration').nextElementSibling).toHaveTextContent('—')
  })

  it('shows em-dash rows for a failed query and singular row label', () => {
    const { rerender } = render(
      <HistoryDetailPanel
        entry={makeHistoryEntry({ success: false, errorMessage: 'boom' })}
        onOpenInEditor={vi.fn()}
      />
    )
    expect(screen.getByText('Rows').nextElementSibling).toHaveTextContent('—')

    rerender(
      <HistoryDetailPanel
        entry={makeHistoryEntry({ rowCount: 1, databaseName: null })}
        onOpenInEditor={vi.fn()}
      />
    )
    expect(screen.getByText('1 row')).toBeInTheDocument()
    expect(screen.getByText('Database').nextElementSibling).toHaveTextContent('—')
  })

  it('shows duration in seconds for >= 1000ms', () => {
    const entry = makeHistoryEntry({ durationMs: 2500 })

    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    expect(screen.getByText('2.5 s')).toBeInTheDocument()
  })

  it('Copy SQL button copies the SQL text to clipboard', async () => {
    const user = userEvent.setup()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: writeTextMock } })

    const entry = makeHistoryEntry({ sqlText: 'SELECT 1' })
    render(<HistoryDetailPanel entry={entry} onOpenInEditor={vi.fn()} />)

    await user.click(screen.getByTestId('history-copy-sql'))
    expect(writeTextMock).toHaveBeenCalledWith('SELECT 1')

    vi.unstubAllGlobals()
  })

  it('Copy SQL button does nothing when entry is null', () => {
    render(<HistoryDetailPanel entry={null} onOpenInEditor={vi.fn()} />)
    expect(screen.queryByTestId('history-copy-sql')).not.toBeInTheDocument()
  })
})
