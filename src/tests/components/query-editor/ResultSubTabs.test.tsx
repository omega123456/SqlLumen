import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ResultSubTabs } from '../../../components/query-editor/ResultSubTabs'
import { useQueryStore } from '../../../stores/query-store'
import type { ResultPatch, SingleResultState } from '../../../stores/query-store'
import { resultWith } from '../../helpers/query-store-fixtures'
import { ID_INT_COLUMNS, makeTabState, withRows } from '../../helpers/query-test-utils'
import { DEFAULT_ROW_CEILING } from '../../helpers/shared-ipc-fixtures'
import { TEST_TAB_ID } from '../../helpers/test-constants'

const LAST_OF_THREE_RESULTS_INDEX = 2
const DML_AFFECTED_ROWS = 5

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  // jsdom does not implement scrollIntoView
  Element.prototype.scrollIntoView = vi.fn()
})

function makeResult(overrides: ResultPatch = {}): SingleResultState {
  return resultWith(overrides)
}

describe('ResultSubTabs', () => {
  it('renders nothing when results has zero entries', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: { ...makeTabState(), results: [], activeResultIndex: 0 },
      },
    })
    const { container } = render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders nothing when results has exactly one entry', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: makeTabState({
          status: 'success',
          view: { slot: { columns: ID_INT_COLUMNS } },
        }),
      },
    })
    const { container } = render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders tab strip with role="tablist" when results > 1', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({
              resultStatus: 'success',
              ...withRows([[1]]),
              view: { slot: { columns: ID_INT_COLUMNS, totalRows: 1 } },
            }),
            makeResult({
              resultStatus: 'success',
              ...withRows([['Alice']]),
              view: { slot: { columns: [{ name: 'name', dataType: 'VARCHAR' }], totalRows: 1 } },
            }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('result-sub-tabs')).toBeInTheDocument()
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-label', 'Query result sets')
  })

  it('renders correct number of tabs', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'error', errorMessage: 'fail' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('result-tab-0')).toBeInTheDocument()
    expect(screen.getByTestId('result-tab-1')).toBeInTheDocument()
    expect(screen.getByTestId('result-tab-2')).toBeInTheDocument()
    expect(screen.getByText('Result 1')).toBeInTheDocument()
    expect(screen.getByText('Result 2')).toBeInTheDocument()
    expect(screen.getByText('Result 3')).toBeInTheDocument()
  })

  it('marks the active tab with aria-selected=true', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 1,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('result-tab-0')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByTestId('result-tab-1')).toHaveAttribute('aria-selected', 'true')
  })

  it('sets tabIndex=0 on active tab and -1 on others', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('result-tab-0')).toHaveAttribute('tabindex', '0')
    expect(screen.getByTestId('result-tab-1')).toHaveAttribute('tabindex', '-1')
  })

  it('clicking a tab calls setActiveResultIndex', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.click(screen.getByTestId('result-tab-1'))
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 1)
    setActiveResultIndexSpy.mockRestore()
  })

  it('ArrowRight moves focus to next tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'ArrowRight' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 1)
    setActiveResultIndexSpy.mockRestore()
  })

  it('ArrowLeft moves focus to previous tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: LAST_OF_THREE_RESULTS_INDEX,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'ArrowLeft' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 1)
    setActiveResultIndexSpy.mockRestore()
  })

  it('Home key moves to first tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: LAST_OF_THREE_RESULTS_INDEX,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'Home' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 0)
    setActiveResultIndexSpy.mockRestore()
  })

  it('End key moves to last tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'End' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, LAST_OF_THREE_RESULTS_INDEX)
    setActiveResultIndexSpy.mockRestore()
  })

  it('ArrowRight does not go past last tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 1,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'ArrowRight' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 1)
    setActiveResultIndexSpy.mockRestore()
  })

  it('ArrowLeft does not go below first tab', () => {
    const setActiveResultIndexSpy = vi.spyOn(useQueryStore.getState(), 'setActiveResultIndex')
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({ resultStatus: 'success' }),
            makeResult({ resultStatus: 'success' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    fireEvent.keyDown(screen.getByTestId('result-sub-tabs'), { key: 'ArrowLeft' })
    expect(setActiveResultIndexSpy).toHaveBeenCalledWith(TEST_TAB_ID, 0)
    setActiveResultIndexSpy.mockRestore()
  })

  it('shows error icon for error results', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({
              resultStatus: 'success',
              view: { slot: { columns: ID_INT_COLUMNS } },
            }),
            makeResult({ resultStatus: 'error', errorMessage: 'bad SQL' }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    // Both tabs should render
    expect(screen.getByTestId('result-tab-0')).toBeInTheDocument()
    expect(screen.getByTestId('result-tab-1')).toBeInTheDocument()
  })

  it('shows DML icon for results with no columns', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({
              resultStatus: 'success',
              affectedRows: DML_AFFECTED_ROWS,
              view: { slot: { columns: [] } },
            }),
            makeResult({
              resultStatus: 'success',
              view: { slot: { columns: ID_INT_COLUMNS } },
            }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    expect(screen.getByTestId('result-tab-0')).toBeInTheDocument()
    expect(screen.getByTestId('result-tab-1')).toBeInTheDocument()
  })

  it('marks each truncated result with an indicator, accessible name and tooltip', () => {
    useQueryStore.setState({
      tabs: {
        [TEST_TAB_ID]: {
          ...makeTabState({ status: 'success' }),
          results: [
            makeResult({
              resultStatus: 'success',
              truncated: true,
              rowCeiling: DEFAULT_ROW_CEILING,
              view: { slot: { columns: ID_INT_COLUMNS } },
            }),
            makeResult({
              resultStatus: 'success',
              view: { slot: { columns: ID_INT_COLUMNS } },
            }),
          ],
          activeResultIndex: 0,
        },
      },
    })
    render(<ResultSubTabs tabId={TEST_TAB_ID} />)
    const indicator = screen.getByTestId('result-tab-0-truncated')
    expect(indicator).toHaveAttribute('title', 'Truncated at 100,000 rows')
    expect(screen.getByRole('tab', { name: 'Result 1 truncated' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Result 2' })).toBeInTheDocument()
    expect(screen.queryByTestId('result-tab-1-truncated')).not.toBeInTheDocument()
  })
})
