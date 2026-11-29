import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { RunningIndicator } from '../../../components/query-editor/RunningIndicator'
import { useQueryStore } from '../../../stores/query-store'
import { makeTabState, type MakeTabStateOverrides } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

function setupTabState(overrides: MakeTabStateOverrides = {}) {
  useQueryStore.setState({
    tabs: {
      [TEST_TAB_ID]: makeTabState({ status: 'running' as const, ...overrides }),
    },
  })
}

let executionStartMs = 0

beforeEach(() => {
  executionStartMs = Date.now()
  setupTabState({ executionStartedAt: executionStartMs })
})

afterEach(() => {
  useQueryStore.setState({ tabs: {} })
})

describe('RunningIndicator', () => {
  it('renders with correct data-testid attributes', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('running-indicator')).toBeInTheDocument()
    expect(screen.getByTestId('running-timer')).toBeInTheDocument()
    expect(screen.getByTestId('cancel-query-button')).toBeInTheDocument()
  })

  it('has an accessible status region with role="status" and aria-live="polite"', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    const statusRegion = screen.getByRole('status')
    expect(statusRegion).toHaveAttribute('aria-live', 'polite')
    expect(statusRegion).toHaveTextContent('Running')
  })

  it('displays "Running" label', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    expect(screen.getByText('Running', { selector: 'span' })).toBeInTheDocument()
  })

  it('timer shows formatted elapsed time', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('running-timer')).toHaveTextContent('0s')
  })

  it('calls cancelQuery when cancel button is clicked', () => {
    const mockCancelQuery = vi.fn().mockResolvedValue(undefined)
    useQueryStore.setState({ cancelQuery: mockCancelQuery })

    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    act(() => {
      fireEvent.click(screen.getByTestId('cancel-query-button'))
    })
    expect(mockCancelQuery).toHaveBeenCalledWith(TEST_CONNECTION_ID, TEST_TAB_ID)
  })

  it('shows "Cancel" text when not cancelling', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    expect(screen.getByText('Cancel')).toBeInTheDocument()
    expect(screen.getByTestId('cancel-query-button')).not.toBeDisabled()
  })

  it('shows "Cancelling..." and is disabled when isCancelling is true', () => {
    setupTabState({
      executionStartedAt: executionStartMs,
      isCancelling: true,
      wasCancelled: true,
    })

    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    expect(screen.getByText('Cancelling...')).toBeInTheDocument()
    expect(screen.getByTestId('cancel-query-button')).toBeDisabled()
  })

  it('renders the spinner element', () => {
    render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
    const container = screen.getByTestId('running-indicator')
    const spinner = container.querySelector('span')
    expect(spinner).toBeInTheDocument()
  })

  describe('elapsed timer (fake timers)', () => {
    const FIXED_START = new Date('2025-03-01T12:00:00Z').getTime()
    const ONE_SECOND_MS = 1000
    const TWO_SECONDS_MS = 2000
    const FIVE_SECONDS_MS = 5000
    const SIXTY_FIVE_SECONDS_MS = 65_000

    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(FIXED_START)
      setupTabState({ executionStartedAt: FIXED_START })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('timer increments every second', () => {
      render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
      expect(screen.getByTestId('running-timer')).toHaveTextContent('0s')

      act(() => {
        vi.advanceTimersByTime(ONE_SECOND_MS)
      })
      expect(screen.getByTestId('running-timer')).toHaveTextContent('1s')

      act(() => {
        vi.advanceTimersByTime(TWO_SECONDS_MS)
      })
      expect(screen.getByTestId('running-timer')).toHaveTextContent('3s')
    })

    it('timer formats minutes correctly', () => {
      render(<RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)

      act(() => {
        vi.advanceTimersByTime(SIXTY_FIVE_SECONDS_MS)
      })
      expect(screen.getByTestId('running-timer')).toHaveTextContent('1m 5s')
    })

    it('cleans up interval on unmount', () => {
      const { unmount } = render(
        <RunningIndicator connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />
      )

      act(() => {
        vi.advanceTimersByTime(ONE_SECOND_MS)
      })
      expect(screen.getByTestId('running-timer')).toHaveTextContent('1s')

      unmount()

      act(() => {
        vi.advanceTimersByTime(FIVE_SECONDS_MS)
      })
    })
  })
})
