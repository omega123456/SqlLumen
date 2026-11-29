import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { StatusBar } from '../../../../components/layout/StatusBar'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { seedVisibleConnection } from '../../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../../stores/query-store'
import { useSettingsStore } from '../../../../stores/settings-store'
import { useUpdateStore } from '../../../../stores/update-store'
import userEvent from '@testing-library/user-event'
import { ipc } from '../../../ipc-mock'
import { makeTabState } from '../../../helpers/query-test-utils'
import { makeActiveConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { queryTab } from '../../../helpers/workspace-tab-fixtures'
import { setupActiveConnection, setUpStatusBarTest, cleanUpStatusBarTest } from './test-helpers'

beforeEach(() => {
  setUpStatusBarTest()
})
afterEach(async () => {
  await cleanUpStatusBarTest()
})

describe('StatusBar', () => {
  it('renders the Ready status text when no connections', () => {
    render(<StatusBar />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
  })

  it('shows update indicator in ready branch and opens updates settings on click', async () => {
    const user = userEvent.setup()
    useUpdateStore.setState({ status: 'available' })

    render(<StatusBar />)

    const indicator = screen.getByTestId('status-bar-update-indicator')
    expect(indicator).toBeInTheDocument()
    await user.click(indicator)

    expect(useSettingsStore.getState().isDialogOpen).toBe(true)
    expect(useSettingsStore.getState().dialogSection).toBe('updates')
  })

  it('shows the connection name, host:port, status, server version and update indicator for the active connection', () => {
    useUpdateStore.setState({ status: 'available' })
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection() },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<StatusBar />)

    expect(screen.queryByText('Ready')).not.toBeInTheDocument()
    expect(screen.getByText(/Test DB/)).toBeInTheDocument()
    expect(screen.getByText(/127\.0\.0\.1/)).toBeInTheDocument()
    expect(screen.getByText(/3306/)).toBeInTheDocument()
    expect(screen.getByText('Connected')).toBeInTheDocument()
    expect(screen.getByTestId('status-dot')).toHaveAttribute('aria-label', 'Status: connected')
    expect(screen.getByText('8.0.35')).toBeInTheDocument()
    expect(screen.getByTestId('status-bar-update-indicator')).toBeInTheDocument()
  })

  it('shows the status text for reconnecting and disconnected connections', () => {
    useConnectionStore.setState({
      activeConnections: { [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'reconnecting' }) },
      activeTabId: TEST_CONNECTION_ID,
    })

    render(<StatusBar />)
    expect(screen.getByText('Reconnecting...')).toBeInTheDocument()

    act(() => {
      useConnectionStore.setState({
        activeConnections: {
          [TEST_CONNECTION_ID]: makeActiveConnection({ status: 'disconnected' }),
        },
      })
    })
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
  })

  describe('run export progress', () => {
    const WRITING_PROGRESS = {
      runFilePath: '/tmp/run.md',
      phase: 'writing' as const,
      statementNumber: 2,
      statementCount: 5,
      rowsWritten: 1_234_567,
      bytesWritten: 88_290_918,
    }

    function setupRunInSecondTab() {
      setupActiveConnection()
      useWorkspaceStore.setState({
        tabsByConnection: {
          [TEST_CONNECTION_ID]: [queryTab(TEST_TAB_ID, 'Query 1'), queryTab('tab-2', 'Query 2')],
        },
        activeTabByConnection: { [TEST_CONNECTION_ID]: TEST_TAB_ID },
      })
      seedVisibleConnection(TEST_CONNECTION_ID)
      useQueryStore.setState({
        tabs: {
          [TEST_TAB_ID]: makeTabState({ status: 'idle' }),
          'tab-2': makeTabState({
            status: 'running',
            connectionId: TEST_CONNECTION_ID,
            runExport: {
              runId: 'run-1',
              runFilePath: '/tmp/run.md',
              progress: WRITING_PROGRESS,
              isActive: true,
            },
          }),
        },
      })
    }

    it('shows a run from another tab with Cancel and opens that tab from its label', async () => {
      const user = userEvent.setup()
      setupRunInSecondTab()
      render(<StatusBar />)

      const label = screen.getByTestId('status-run-progress-label')
      expect(label).toHaveTextContent(
        'Query 2 · Writing statement 2 of 5 · 1,234,567 rows · 84.2 MB'
      )
      await user.click(screen.getByTestId('status-run-cancel'))
      expect(ipc.payloads('cancel_query')[0]).toMatchObject({ tabId: 'tab-2' })

      await user.click(label)

      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe('tab-2')
      expect(screen.getByTestId('status-run-progress-label')).toHaveTextContent(
        /^Writing statement 2 of 5/
      )
      expect(screen.queryByTestId('status-run-cancel')).not.toBeInTheDocument()
      expect(screen.queryByTestId('query-running-info')).not.toBeInTheDocument()
    })

    it.each([
      [{ progress: null, isCancelling: false }, 'Starting the run…'],
      [
        { progress: { ...WRITING_PROGRESS, phase: 'queued' as const }, isCancelling: false },
        'Waiting for the editor session',
      ],
      [
        { progress: { ...WRITING_PROGRESS, phase: 'running' as const }, isCancelling: false },
        'Running statement 2 of 5',
      ],
      [{ progress: WRITING_PROGRESS, isCancelling: true }, 'Cancelling…'],
    ])('labels the active tab run %o as %s', ({ progress, isCancelling }, expectedLabel) => {
      setupRunInSecondTab()
      act(() => {
        useWorkspaceStore.setState({ activeTabByConnection: { [TEST_CONNECTION_ID]: 'tab-2' } })
        useQueryStore.setState((state) => ({
          tabs: {
            ...state.tabs,
            'tab-2': {
              ...state.tabs['tab-2'],
              isCancelling: isCancelling,
              runExport: {
                runId: 'run-1',
                runFilePath: '/tmp/run.md',
                progress: progress,
                isActive: true,
              },
            },
          },
        }))
      })

      render(<StatusBar />)

      expect(screen.getByTestId('status-run-progress-label')).toHaveTextContent(expectedLabel)
    })
  })
})
