import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../../../../components/query-editor/ResultPanel'
import { useQueryStore } from '../../../../stores/query-store'
import { resultWith } from '../../../helpers/query-store-fixtures'
import {
  SAMPLE_RESULT,
  seedDefaultResultPanelTab,
  spyOnResultPanelViews,
} from './test-helpers'

describe('ResultPanel — rendering', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    spyOnResultPanelViews()
    seedDefaultResultPanelTab()
  })

  it('renders the grid result view and row count', () => {
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    expect(screen.getByTestId('result-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('grid-view')).toHaveTextContent('Grid surface: tab1')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('id', 'result-tabpanel-tab1-0')
  })

  it('handles empty successful results', () => {
    act(() => {
      useQueryStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          tab1: {
            ...state.tabs.tab1,
            results: [
              resultWith(
                {
                  view: { slot: { columns: [] } },
                  affectedRows: 0,
                },
                SAMPLE_RESULT
              ),
            ],
          },
        },
      }))
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    const success = screen.getByTestId('dml-success')
    expect(success).toHaveTextContent('Query executed successfully')
    expect(success).toHaveAttribute('data-severity', 'success')
    expect(success).toHaveAttribute('role', 'status')
  })

  it('shows query errors in an error InfoBar with a glyph', () => {
    act(() => {
      useQueryStore.setState((state) => ({
        tabs: {
          ...state.tabs,
          tab1: {
            ...state.tabs.tab1,
            tabStatus: 'error',
            results: [
              resultWith(
                {
                  resultStatus: 'error' as const,
                  view: { slot: { columns: [] } },
                  errorMessage: "Table 'shop.user' doesn't exist",
                },
                SAMPLE_RESULT
              ),
            ],
          },
        },
      }))
    })
    render(<ResultPanel tabId="tab1" connectionId="c1" />)
    const error = screen.getByTestId('result-error')
    expect(error).toHaveAttribute('data-severity', 'error')
    expect(error).toHaveAttribute('role', 'alert')
    expect(error).toHaveTextContent('Query failed')
    expect(error).toHaveTextContent("Table 'shop.user' doesn't exist")
    expect(error.querySelector('[aria-hidden="true"]')).toHaveTextContent('✕')
  })

  it('renders idle empty state when no results exist', () => {
    act(() => useQueryStore.setState({ tabs: {} }))
    render(<ResultPanel tabId="missing" connectionId="c1" />)
    expect(screen.getByText('Run a query to see results')).toBeInTheDocument()
  })

  it('does not create a result tabpanel when embedded under the combined strip', () => {
    render(<ResultPanel tabId="tab1" connectionId="c1" hideSubTabs />)

    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument()
    expect(screen.getByTestId('result-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('grid-view')).toHaveTextContent('Grid surface: tab1')
  })
})
