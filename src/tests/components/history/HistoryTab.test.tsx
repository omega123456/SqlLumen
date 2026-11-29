import { describe, it, expect, vi, beforeEach } from 'vitest'
import { milliseconds } from 'date-fns'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HistoryTab } from '../../../components/history/HistoryTab'
import { useConnectionStore } from '../../../stores/connection-store'
import { useHistoryStore } from '../../../stores/history-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../stores/query-store'
import type { HistoryEntry } from '../../../types/schema'
import { makeActiveConnection, resetConnectionStore } from '../../helpers/connection-test-utils'
import { historyTab } from '../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from '../../helpers/test-constants'

function makeHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: 1,
    connectionId: TEST_CONNECTION_ID,
    databaseName: TEST_DATABASE,
    sqlText: 'SELECT * FROM users',
    timestamp: new Date().toISOString(),
    durationMs: 42,
    rowCount: 10,
    affectedRows: 0,
    success: true,
    errorMessage: null,
    ...overrides,
  }
}

const TAB = historyTab(TEST_TAB_ID)
const PAST_24H_MIN_AGE_HOURS = 23
const PAST_24H_MAX_AGE_HOURS = 25

beforeEach(() => {
  useHistoryStore.setState({
    entriesByConnection: {},
    totalByConnection: {},
    pageByConnection: {},
    searchByConnection: {},
    sinceByConnection: {},
    isLoadingByConnection: {},
    isLoadingMoreByConnection: {},
    errorByConnection: {},
    pageSize: 50,
  })
  resetConnectionStore()
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
  useQueryStore.setState({ tabs: {} })
  vi.clearAllMocks()
})

describe('HistoryTab', () => {
  it('shows "No active connection" when connection is absent', () => {
    render(<HistoryTab tab={TAB} />)
    expect(screen.getByText('No active connection')).toBeInTheDocument()
    expect(screen.getByTestId('history-tab')).toBeInTheDocument()
  })

  it('renders filter panel, table, and detail panel when connected', async () => {
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<HistoryTab tab={TAB} />)

    await waitFor(() => {
      expect(screen.getByTestId('history-filter-panel')).toBeInTheDocument()
      expect(screen.getByTestId('history-table')).toBeInTheDocument()
      expect(screen.getByTestId('history-detail-panel')).toBeInTheDocument()
    })
  })

  it('loads history on mount with no time-range cutoff', async () => {
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const loadHistorySpy = vi.fn()
    useHistoryStore.setState({ loadHistory: loadHistorySpy })

    render(<HistoryTab tab={TAB} />)

    await waitFor(() => {
      expect(loadHistorySpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, { page: 1, since: null })
    })
  })

  it('does not load history while the tab is inactive', async () => {
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const loadHistorySpy = vi.fn()
    useHistoryStore.setState({ loadHistory: loadHistorySpy })

    const { rerender } = render(<HistoryTab tab={TAB} isActive={false} />)

    // Nothing requested while hidden.
    expect(loadHistorySpy).not.toHaveBeenCalled()

    // Becoming active refreshes (covers the "open the tab" auto-refresh).
    rerender(<HistoryTab tab={TAB} isActive />)
    await waitFor(() => {
      expect(loadHistorySpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, { page: 1, since: null })
    })
  })

  it('changing the time range reloads with the matching cutoff', async () => {
    const user = userEvent.setup()
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const loadHistorySpy = vi.fn()
    useHistoryStore.setState({ loadHistory: loadHistorySpy })

    render(<HistoryTab tab={TAB} />)

    await waitFor(() => {
      expect(loadHistorySpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, { page: 1, since: null })
    })

    // Switch to "Past 24h" — backend reload requested with a ~24h cutoff.
    await user.click(screen.getByTestId('filter-24h'))

    await waitFor(() => {
      const calls = loadHistorySpy.mock.calls
      const lastCall = calls[calls.length - 1]
      expect(lastCall?.[0]).toBe(TEST_CONNECTION_ID)
      expect(lastCall?.[1].page).toBe(1)
      const since = lastCall?.[1].since as string
      const ageMs = Date.now() - new Date(since).getTime()
      expect(ageMs).toBeGreaterThan(milliseconds({ hours: PAST_24H_MIN_AGE_HOURS }))
      expect(ageMs).toBeLessThan(milliseconds({ hours: PAST_24H_MAX_AGE_HOURS }))
    })
  })

  it('clicking a row selects it and shows detail', async () => {
    const user = userEvent.setup()
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const entry = makeHistoryEntry({
      id: 1,
      sqlText: 'SELECT * FROM users',
      durationMs: 42,
      success: true,
    })

    // Mock loadHistory so the on-activation refresh does not replace the
    // pre-seeded rows with the empty default IPC fixture.
    useHistoryStore.setState({
      entriesByConnection: { [TEST_CONNECTION_ID]: [entry] },
      totalByConnection: { [TEST_CONNECTION_ID]: 1 },
      loadHistory: vi.fn(),
    })

    render(<HistoryTab tab={TAB} />)

    // Detail shows empty state
    await waitFor(() => {
      expect(screen.getByTestId('history-detail-empty')).toBeInTheDocument()
    })

    // Click the row
    await user.click(screen.getByTestId('history-table-row-1'))

    // Detail should now show entry data
    await waitFor(() => {
      expect(screen.queryByTestId('history-detail-empty')).not.toBeInTheDocument()
      expect(screen.getByTestId('history-detail-panel').querySelector('pre')).toHaveTextContent(
        'SELECT * FROM users'
      )
      expect(screen.getByText('42 ms')).toBeInTheDocument()
      // Connection name comes from the active connection profile
      expect(screen.getByText('Test DB')).toBeInTheDocument()
    })
  })

  it('"Open in editor" opens a query tab pre-filled with SQL text', async () => {
    const user = userEvent.setup()
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const entry = makeHistoryEntry({
      id: 1,
      sqlText: 'SELECT * FROM orders',
    })

    useHistoryStore.setState({
      entriesByConnection: { [TEST_CONNECTION_ID]: [entry] },
      totalByConnection: { [TEST_CONNECTION_ID]: 1 },
      loadHistory: vi.fn(),
    })

    render(<HistoryTab tab={TAB} />)

    // Select the row first
    await user.click(screen.getByTestId('history-table-row-1'))

    // Click "Open in editor"
    await waitFor(() => {
      expect(screen.getByTestId('history-open-in-editor')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('history-open-in-editor'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs).toEqual([
      expect.objectContaining({ type: 'query-editor', label: 'History query' }),
    ])

    const queryTab = useQueryStore.getState().tabs[tabs[0].id]
    expect(queryTab?.content).toBe('SELECT * FROM orders')
  })

  it('shows loading state when loading with no entries', async () => {
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    useHistoryStore.setState({
      isLoadingByConnection: { [TEST_CONNECTION_ID]: true },
      entriesByConnection: {},
      loadHistory: vi.fn(),
    })

    render(<HistoryTab tab={TAB} />)

    await waitFor(() => {
      expect(screen.getByTestId('history-loading')).toBeInTheDocument()
      expect(screen.getByText('Loading history...')).toBeInTheDocument()
    })
  })

  it('shows error state with retry button', async () => {
    const user = userEvent.setup()
    const conn = makeActiveConnection()
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: conn },
      activeTabId: TEST_CONNECTION_ID,
    })

    const loadHistorySpy = vi.fn()
    useHistoryStore.setState({
      errorByConnection: { [TEST_CONNECTION_ID]: 'Failed to load history' },
      loadHistory: loadHistorySpy,
    })

    render(<HistoryTab tab={TAB} />)

    await waitFor(() => {
      expect(screen.getByTestId('history-error')).toBeInTheDocument()
      expect(screen.getByText('Failed to load history')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('history-retry'))
    expect(loadHistorySpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, { page: 1, since: null })
  })
})
