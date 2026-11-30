import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HistoryTable } from '../../../components/history/HistoryTable'
import { useHistoryStore } from '../../../stores/history-store'
import type { HistoryEntry } from '../../../types/schema'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  ACTION_OPEN_ENTRY_ID,
  DEFAULT_HISTORY_ENTRY,
  DEFAULT_HISTORY_PAGE_SIZE,
  DOUBLE_CLICK_ENTRY_ID,
  SECOND_HISTORY_ENTRY_ID,
  THIRD_HISTORY_ENTRY_ID,
  TOTAL_HISTORY_ROWS_FOR_PAGINATION,
} from './history.fixtures'

const CLICKED_ENTRY_ID = 42
const KEYBOARD_SELECTED_ENTRY_ID = 5

function makeHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    ...DEFAULT_HISTORY_ENTRY,
    ...overrides,
  }
}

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
    pageSize: DEFAULT_HISTORY_PAGE_SIZE,
  })
  vi.clearAllMocks()
})

describe('HistoryTable', () => {
  it('renders entries in table rows', () => {
    const entries = [
      makeHistoryEntry({ id: 1, sqlText: 'SELECT 1' }),
      makeHistoryEntry({ id: SECOND_HISTORY_ENTRY_ID, sqlText: 'SELECT 2' }),
    ]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTestId('history-table-row-1')).toBeInTheDocument()
    expect(screen.getByTestId('history-table-row-2')).toBeInTheDocument()
    expect(screen.getByText('SELECT 1')).toBeInTheDocument()
    expect(screen.getByText('SELECT 2')).toBeInTheDocument()
  })

  it('shows empty state when there are no entries', () => {
    render(
      <HistoryTable
        entries={[]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTestId('history-table-empty')).toBeInTheDocument()
    expect(screen.getByText('History is empty. Queries you run appear here.')).toBeInTheDocument()
  })

  it('clicking a row calls onSelectEntry', async () => {
    const user = userEvent.setup()
    const onSelectEntry = vi.fn()
    const entries = [makeHistoryEntry({ id: CLICKED_ENTRY_ID })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={onSelectEntry}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    await user.click(screen.getByTestId(`history-table-row-${CLICKED_ENTRY_ID}`))
    expect(onSelectEntry).toHaveBeenCalledWith(CLICKED_ENTRY_ID)
  })

  it('selected row has correct aria-selected state', () => {
    const entries = [makeHistoryEntry({ id: 1 }), makeHistoryEntry({ id: SECOND_HISTORY_ENTRY_ID })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={1}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTestId('history-table-row-1')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('history-table-row-2')).toHaveAttribute('aria-selected', 'false')
  })

  it('entry count badge shows correct count', () => {
    const entries = [
      makeHistoryEntry({ id: 1 }),
      makeHistoryEntry({ id: SECOND_HISTORY_ENTRY_ID }),
      makeHistoryEntry({ id: THIRD_HISTORY_ENTRY_ID }),
    ]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTestId('history-count-badge')).toHaveTextContent('3 entries')
  })

  it('shows singular "entry" for single item', () => {
    const entries = [makeHistoryEntry({ id: 1 })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTestId('history-count-badge')).toHaveTextContent('1 entry')
  })

  it('"Load more results" button calls loadMore when more rows exist in range', async () => {
    const user = userEvent.setup()
    const loadMoreSpy = vi.fn()
    useHistoryStore.setState({
      totalByConnection: { [TEST_CONNECTION_ID]: TOTAL_HISTORY_ROWS_FOR_PAGINATION },
      loadMore: loadMoreSpy,
    })

    const entries = [makeHistoryEntry({ id: 1 })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    const loadMoreBtn = screen.getByTestId('history-load-more')
    expect(loadMoreBtn).toHaveTextContent('Load more results')
    await user.click(loadMoreBtn)
    expect(loadMoreSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID)
  })

  it('does not show "Load more results" when all in-range rows are loaded', () => {
    useHistoryStore.setState({
      totalByConnection: { [TEST_CONNECTION_ID]: 1 },
    })

    const entries = [makeHistoryEntry({ id: 1 })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.queryByTestId('history-load-more')).not.toBeInTheDocument()
  })

  it('disables the load-more button and shows a label while appending', () => {
    useHistoryStore.setState({
      totalByConnection: { [TEST_CONNECTION_ID]: TOTAL_HISTORY_ROWS_FOR_PAGINATION },
      isLoadingMoreByConnection: { [TEST_CONNECTION_ID]: true },
    })

    const entries = [makeHistoryEntry({ id: 1 })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    const btn = screen.getByTestId('history-load-more')
    expect(btn).toBeDisabled()
    expect(btn).toHaveTextContent('Loading')
  })

  it('renders database and timestamp columns', () => {
    const entries = [
      makeHistoryEntry({
        id: 1,
        databaseName: 'mydb',
        timestamp: '2025-06-15T10:30:00Z',
      }),
    ]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByText('mydb')).toBeInTheDocument()
  })

  it('renders em-dash for null database', () => {
    const entries = [makeHistoryEntry({ id: 1, databaseName: null })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('clicking ACTION button calls onOpenInEditor', async () => {
    const user = userEvent.setup()
    const onOpenInEditor = vi.fn()
    const entry = makeHistoryEntry({ id: ACTION_OPEN_ENTRY_ID })

    render(
      <HistoryTable
        entries={[entry]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={onOpenInEditor}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    await user.click(screen.getByTestId('history-action-open-7'))
    expect(onOpenInEditor).toHaveBeenCalledWith(entry)
  })

  it('double-clicking a row calls onOpenInEditor', async () => {
    const user = userEvent.setup()
    const onOpenInEditor = vi.fn()
    const entry = makeHistoryEntry({ id: DOUBLE_CLICK_ENTRY_ID })

    render(
      <HistoryTable
        entries={[entry]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={onOpenInEditor}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    await user.dblClick(screen.getByTestId('history-table-row-9'))
    expect(onOpenInEditor).toHaveBeenCalledWith(entry)
  })

  it('pressing Enter on a row calls onSelectEntry', async () => {
    const user = userEvent.setup()
    const onSelectEntry = vi.fn()
    const entries = [makeHistoryEntry({ id: KEYBOARD_SELECTED_ENTRY_ID })]

    render(
      <HistoryTable
        entries={entries}
        selectedEntryId={null}
        onSelectEntry={onSelectEntry}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    const row = screen.getByTestId(`history-table-row-${KEYBOARD_SELECTED_ENTRY_ID}`)
    row.focus()
    await user.keyboard('{Enter}')
    expect(onSelectEntry).toHaveBeenCalledWith(KEYBOARD_SELECTED_ENTRY_ID)
  })

  it('typing in the search box calls setSearch for the connection', async () => {
    const user = userEvent.setup()
    const setSearch = vi.fn()
    useHistoryStore.setState({ setSearch })

    render(
      <HistoryTable
        entries={[makeHistoryEntry()]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    await user.type(screen.getByTestId('history-search'), 'x')
    expect(setSearch).toHaveBeenCalledWith(TEST_CONNECTION_ID, 'x')
  })

  it('shows a no-match message when a search filters everything out', () => {
    useHistoryStore.setState({ searchByConnection: { [TEST_CONNECTION_ID]: 'orders' } })

    render(
      <HistoryTable
        entries={[]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByText('No queries match "orders"')).toBeInTheDocument()
    expect(screen.getByTestId('history-clear')).toBeDisabled()
  })

  it('Clear history calls clearAll for the connection', async () => {
    const user = userEvent.setup()
    const clearAll = vi.fn().mockResolvedValue(undefined)
    useHistoryStore.setState({ clearAll })

    render(
      <HistoryTable
        entries={[makeHistoryEntry()]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    await user.click(screen.getByTestId('history-clear'))
    expect(clearAll).toHaveBeenCalledWith(TEST_CONNECTION_ID)
  })

  it('shows a success or failure status per row', () => {
    render(
      <HistoryTable
        entries={[
          makeHistoryEntry({ id: 1 }),
          makeHistoryEntry({ id: SECOND_HISTORY_ENTRY_ID, success: false }),
        ]}
        selectedEntryId={null}
        onSelectEntry={vi.fn()}
        onOpenInEditor={vi.fn()}
        connectionId={TEST_CONNECTION_ID}
      />
    )

    expect(screen.getByTitle('Succeeded')).toHaveTextContent('✓')
    expect(screen.getByTitle('Failed')).toHaveTextContent('✕')
  })
})
