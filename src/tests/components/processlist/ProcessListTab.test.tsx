import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { ipc } from '../../../tests/ipc-mock'
import ProcessListTab from '../../../components/processlist/ProcessListTab'
import { useProcessListStore } from '../../../stores/processlist-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

const PAST_DEFAULT_REFRESH_INTERVAL_MS = 2100
const PAUSED_REFRESH_WAIT_MS = 2000

const MOCK_ROWS = [
  {
    id: 1,
    user: 'root',
    host: 'localhost',
    db: TEST_DATABASE,
    command: 'Query',
    time: 5,
    state: 'executing',
    info: 'SELECT 1',
  },
  {
    id: 2,
    user: 'app',
    host: '10.0.0.1',
    db: null,
    command: 'Sleep',
    time: 100,
    state: '',
    info: null,
  },
]

function setupStore() {
  useProcessListStore.setState({
    ...useProcessListStore.getInitialState(),
    hasFetchedByConnection: { [TEST_CONNECTION_ID]: true },
  })

  const conn = makeActiveConnection({
    id: TEST_CONNECTION_ID,
    profile: makeSavedConnection({ id: 'profile-1' }),
  })
  useConnectionStore.setState({
    activeConnections: { [TEST_CONNECTION_ID]: conn },
    activeTabId: TEST_CONNECTION_ID,
  })
}

describe('ProcessListTab', () => {
  beforeEach(() => {
    ipc.override('get_processlist', () => MOCK_ROWS)
    ipc.override('kill_queries', () => [])
    setupStore()
  })

  it('renders toolbar and grid', async () => {
    render(
      <ProcessListTab
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        isActive={true}
      />
    )
    expect(screen.getByTestId('processlist-tab')).toBeInTheDocument()
    expect(screen.getByTestId('processlist-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('processlist-grid')).toBeInTheDocument()
    await waitFor(() => {
      expect(useProcessListStore.getState().rowsByConnection[TEST_CONNECTION_ID]).toEqual(MOCK_ROWS)
    })
  })

  it('fetches on open even when the connection was fetched before', async () => {
    render(
      <ProcessListTab
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        isActive={true}
      />
    )
    await waitFor(() => {
      expect(useProcessListStore.getState().rowsByConnection[TEST_CONNECTION_ID]).toEqual(MOCK_ROWS)
    })
  })

  it('refreshes immediately when the tab is brought back into focus', () => {
    const originalFetch = useProcessListStore.getState().fetchProcessList
    const fetchSpy = vi.fn()
    useProcessListStore.setState({
      refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: 60_000 },
      rowsByConnection: { [TEST_CONNECTION_ID]: MOCK_ROWS },
      fetchProcessList: fetchSpy,
    })

    const { rerender, unmount } = render(
      <ProcessListTab
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        isActive={true}
      />
    )
    try {
      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
        TEST_CONNECTION_ID,
        TEST_CONNECTION_ID,
        false
      )

      rerender(
        <ProcessListTab
          connectionId={TEST_CONNECTION_ID}
          sessionId={TEST_CONNECTION_ID}
          isActive={false}
        />
      )
      expect(fetchSpy.mock.calls).toEqual([[TEST_CONNECTION_ID, TEST_CONNECTION_ID, false]])

      rerender(
        <ProcessListTab
          connectionId={TEST_CONNECTION_ID}
          sessionId={TEST_CONNECTION_ID}
          isActive={true}
        />
      )
      expect(fetchSpy.mock.calls).toEqual([
        [TEST_CONNECTION_ID, TEST_CONNECTION_ID, false],
        [TEST_CONNECTION_ID, TEST_CONNECTION_ID, false],
      ])
    } finally {
      unmount()
      useProcessListStore.setState({ fetchProcessList: originalFetch })
    }
  })

  it('fetches process list on first activation', async () => {
    useProcessListStore.setState({
      hasFetchedByConnection: { [TEST_CONNECTION_ID]: false },
    })
    render(
      <ProcessListTab
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        isActive={true}
      />
    )
    await waitFor(() => {
      expect(useProcessListStore.getState().rowsByConnection[TEST_CONNECTION_ID]).toEqual(MOCK_ROWS)
    })
  })

  it('does not fetch when not active', () => {
    render(
      <ProcessListTab
        connectionId={TEST_CONNECTION_ID}
        sessionId={TEST_CONNECTION_ID}
        isActive={false}
      />
    )
    expect(useProcessListStore.getState().rowsByConnection[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('sets up auto-refresh interval', async () => {
    vi.useFakeTimers()
    try {
      useProcessListStore.setState({
        refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: 2000 },
        // Pre-populate rows so we don't depend on async fetch
        rowsByConnection: { [TEST_CONNECTION_ID]: MOCK_ROWS },
        lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
        hasFetchedByConnection: { [TEST_CONNECTION_ID]: false },
      })

      const fetchSpy = vi.fn()
      useProcessListStore.setState({ fetchProcessList: fetchSpy })

      render(
        <ProcessListTab
          connectionId={TEST_CONNECTION_ID}
          sessionId={TEST_CONNECTION_ID}
          isActive={true}
        />
      )

      // Initial auto-initiated fetch
      expect(fetchSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_CONNECTION_ID, false)
      fetchSpy.mockClear()

      // Advance past interval
      act(() => {
        vi.advanceTimersByTime(PAST_DEFAULT_REFRESH_INTERVAL_MS)
      })

      expect(fetchSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_CONNECTION_ID, false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('pauses auto-refresh when confirm dialog is open', async () => {
    vi.useFakeTimers()
    try {
      useProcessListStore.setState({
        refreshIntervalMsByConnection: { [TEST_CONNECTION_ID]: 1000 },
        isConfirmDialogOpenByConnection: { [TEST_CONNECTION_ID]: true },
        rowsByConnection: { [TEST_CONNECTION_ID]: MOCK_ROWS },
        lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
        hasFetchedByConnection: { [TEST_CONNECTION_ID]: false },
      })

      const fetchSpy = vi.fn()
      useProcessListStore.setState({ fetchProcessList: fetchSpy })

      render(
        <ProcessListTab
          connectionId={TEST_CONNECTION_ID}
          sessionId={TEST_CONNECTION_ID}
          isActive={true}
        />
      )

      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
        TEST_CONNECTION_ID,
        TEST_CONNECTION_ID,
        false
      )
      fetchSpy.mockClear()

      act(() => {
        vi.advanceTimersByTime(PAUSED_REFRESH_WAIT_MS)
      })

      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('uses a 2 second default auto-refresh interval when no override is set', () => {
    vi.useFakeTimers()
    try {
      useProcessListStore.setState({
        rowsByConnection: { [TEST_CONNECTION_ID]: MOCK_ROWS },
        lastRefreshedAtByConnection: { [TEST_CONNECTION_ID]: Date.now() },
        hasFetchedByConnection: { [TEST_CONNECTION_ID]: false },
      })

      const fetchSpy = vi.fn()
      useProcessListStore.setState({ fetchProcessList: fetchSpy })

      render(
        <ProcessListTab
          connectionId={TEST_CONNECTION_ID}
          sessionId={TEST_CONNECTION_ID}
          isActive={true}
        />
      )

      expect(fetchSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_CONNECTION_ID, false)
      fetchSpy.mockClear()

      act(() => {
        vi.advanceTimersByTime(PAST_DEFAULT_REFRESH_INTERVAL_MS)
      })

      expect(fetchSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_CONNECTION_ID, false)
    } finally {
      vi.useRealTimers()
    }
  })
})
