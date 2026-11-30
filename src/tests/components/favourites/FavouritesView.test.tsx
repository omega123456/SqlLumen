import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FavouritesView } from '../../../components/favourites/FavouritesView'
import { useFavoritesStore } from '../../../stores/favorites-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useQueryStore } from '../../../stores/query-store'
import type { FavoriteEntry } from '../../../types/schema'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'

const SECOND_FAVOURITE_ID = 2

function makeFavourite(overrides: Partial<FavoriteEntry> = {}): FavoriteEntry {
  return {
    id: 1,
    name: 'My query',
    sqlText: 'SELECT * FROM orders',
    description: 'Gets all orders',
    category: 'shopdb',
    connectionId: TEST_CONNECTION_ID,
    createdAt: '2025-06-15T10:00:00Z',
    updatedAt: '2025-06-15T10:00:00Z',
    ...overrides,
  }
}

const loadFavoritesKeepingPresetState = vi.fn()

beforeEach(() => {
  useFavoritesStore.setState({
    entries: [],
    isLoading: false,
    error: null,
    connectionId: null,
    dialogOpen: false,
    editingFavorite: null,
  })
  resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
  useQueryStore.setState({ tabs: {} })
  vi.clearAllMocks()
})

describe('FavouritesView', () => {
  it('renders header with title', () => {
    useFavoritesStore.setState({ loadFavorites: loadFavoritesKeepingPresetState })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByText('Favourites')).toBeInTheDocument()
  })

  it('renders New Snippet button', () => {
    useFavoritesStore.setState({ loadFavorites: loadFavoritesKeepingPresetState })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('favourites-new-snippet')).toBeInTheDocument()
  })

  it('renders search input', () => {
    useFavoritesStore.setState({ loadFavorites: loadFavoritesKeepingPresetState })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('favourites-search')).toBeInTheDocument()
  })

  it('shows empty state when there are no favourites', () => {
    useFavoritesStore.setState({ loadFavorites: loadFavoritesKeepingPresetState })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)
    expect(screen.getByTestId('favourites-empty')).toHaveTextContent('No favourites yet')
  })

  it('renders favourite cards when entries exist', () => {
    useFavoritesStore.setState({
      entries: [
        makeFavourite({ id: 1 }),
        makeFavourite({ id: SECOND_FAVOURITE_ID, name: 'Second Query' }),
      ],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('favourites-snippet-card-1')).toBeInTheDocument()
    expect(screen.getByTestId('favourites-snippet-card-2')).toBeInTheDocument()
  })

  it('search filters the list by name', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [
        makeFavourite({ id: 1, name: 'Alpha Query' }),
        makeFavourite({ id: SECOND_FAVOURITE_ID, name: 'Beta Query' }),
      ],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.type(screen.getByTestId('favourites-search'), 'Alpha')

    expect(screen.getByTestId('favourites-snippet-card-1')).toBeInTheDocument()
    expect(screen.queryByTestId('favourites-snippet-card-2')).not.toBeInTheDocument()
  })

  it('search filters the list by description', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [
        makeFavourite({ id: 1, name: 'Alpha', description: 'Finds all users' }),
        makeFavourite({
          id: SECOND_FAVOURITE_ID,
          name: 'Beta',
          description: 'Finds all orders',
        }),
      ],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.type(screen.getByTestId('favourites-search'), 'orders')

    expect(screen.queryByTestId('favourites-snippet-card-1')).not.toBeInTheDocument()
    expect(screen.getByTestId('favourites-snippet-card-2')).toBeInTheDocument()
  })

  it('Insert opens query tab and sets content', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [makeFavourite({ id: 1, name: 'My query', sqlText: 'SELECT 1' })],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('snippet-card-insert'))

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs).toEqual([expect.objectContaining({ type: 'query-editor', label: 'My query' })])

    const queryTab = useQueryStore.getState().tabs[tabs[0].id]
    expect(queryTab?.content).toBe('SELECT 1')
  })

  it('create new opens dialog with null', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({ loadFavorites: loadFavoritesKeepingPresetState })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('favourites-new-snippet'))

    const state = useFavoritesStore.getState()
    expect(state.dialogOpen).toBe(true)
    expect(state.editingFavorite).toBeNull()
  })

  it('edit opens dialog with favourite data', async () => {
    const user = userEvent.setup()
    const entry = makeFavourite({ id: 1 })
    useFavoritesStore.setState({ entries: [entry], loadFavorites: loadFavoritesKeepingPresetState })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('snippet-card-edit'))

    const state = useFavoritesStore.getState()
    expect(state.dialogOpen).toBe(true)
    expect(state.editingFavorite?.id).toBe(1)
  })

  it('delete calls store action after confirmation', async () => {
    const user = userEvent.setup()
    const deleteFavoriteSpy = vi.fn()
    const entry = makeFavourite({ id: 1 })
    useFavoritesStore.setState({
      entries: [entry],
      deleteFavorite: deleteFavoriteSpy,
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('favourites-snippet-card-1'))

    await user.click(screen.getByTestId('favourites-detail-delete'))

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText('Delete favourite')).toBeInTheDocument()

    expect(deleteFavoriteSpy).not.toHaveBeenCalled()

    await user.click(screen.getByTestId('confirm-confirm-button'))
    expect(deleteFavoriteSpy).toHaveBeenCalledWith(1)
  })

  it('cancel delete confirmation does not delete', async () => {
    const user = userEvent.setup()
    const deleteFavoriteSpy = vi.fn()
    const entry = makeFavourite({ id: 1 })
    useFavoritesStore.setState({
      entries: [entry],
      deleteFavorite: deleteFavoriteSpy,
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('favourites-snippet-card-1'))

    await user.click(screen.getByTestId('favourites-detail-delete'))

    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()

    await user.click(screen.getByTestId('confirm-cancel-button'))
    expect(deleteFavoriteSpy).not.toHaveBeenCalled()

    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
  })

  it('loads favourites on mount', () => {
    const loadFavoritesSpy = vi.fn()
    useFavoritesStore.setState({ loadFavorites: loadFavoritesSpy })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    expect(loadFavoritesSpy).toHaveBeenCalledWith(TEST_CONNECTION_ID)
  })

  it('does not mount FavoriteDialog itself (owned by the connection workspace)', () => {
    useFavoritesStore.setState({
      dialogOpen: true,
      editingFavorite: null,
      loadFavorites: loadFavoritesKeepingPresetState,
    })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    expect(screen.queryByTestId('favorite-dialog')).not.toBeInTheDocument()
  })

  it('shows error state with retry button', () => {
    useFavoritesStore.setState({
      error: 'Failed to load',
      loadFavorites: loadFavoritesKeepingPresetState,
    })
    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    expect(screen.getByTestId('favourites-error')).toBeInTheDocument()
    expect(screen.getByText('Failed to load')).toBeInTheDocument()
    expect(screen.getByTestId('favourites-retry')).toBeInTheDocument()
  })

  it('shows no matching snippets when search has no results', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [makeFavourite({ id: 1, name: 'Alpha Query' })],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.type(screen.getByTestId('favourites-search'), 'zzzzz')

    expect(screen.getByTestId('favourites-no-results')).toHaveTextContent('No matching snippets')
  })

  it('selecting a card shows inline detail panel', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [makeFavourite({ id: 1 })],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    expect(screen.queryByTestId('favourites-detail-panel')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('favourites-snippet-card-1'))

    expect(screen.getByTestId('favourites-detail-panel')).toBeInTheDocument()
  })

  it('clicking a selected card deselects it and hides detail panel', async () => {
    const user = userEvent.setup()
    useFavoritesStore.setState({
      entries: [makeFavourite({ id: 1 })],
      loadFavorites: loadFavoritesKeepingPresetState,
    })

    render(<FavouritesView connectionId={TEST_CONNECTION_ID} />)

    await user.click(screen.getByTestId('favourites-snippet-card-1'))
    expect(screen.getByTestId('favourites-detail-panel')).toBeInTheDocument()

    await user.click(screen.getByTestId('favourites-snippet-card-1'))
    expect(screen.queryByTestId('favourites-detail-panel')).not.toBeInTheDocument()
  })
})
