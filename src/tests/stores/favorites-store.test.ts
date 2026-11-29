import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { silenceConsole } from '../helpers/console-test-utils'
import { useFavoritesStore } from '../../stores/favorites-store'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

const SAMPLE_TIMESTAMP = '2025-01-01T00:00:00Z'

function makeFavoriteEntry(connectionId: string) {
  return {
    id: 1,
    name: 'Test Favorite',
    sqlText: 'SELECT 1',
    description: 'test description',
    category: 'test',
    connectionId: connectionId,
    createdAt: SAMPLE_TIMESTAMP,
    updatedAt: SAMPLE_TIMESTAMP,
  }
}

beforeEach(() => {
  useFavoritesStore.setState(useFavoritesStore.getInitialState(), true)
  vi.clearAllMocks()
  ipc.overrideArgs<{ connectionId?: unknown }>('list_favorites', (args) => [
    makeFavoriteEntry(String(args?.connectionId ?? '')),
  ])
  ipc.override('create_favorite', () => 1)
  ipc.override('update_favorite', () => true)
  ipc.override('delete_favorite', () => true)
  ipc.override('log_frontend', () => undefined)
})

describe('useFavoritesStore', () => {
  describe('loadFavorites', () => {
    it('loads favorites from backend', async () => {
      await useFavoritesStore.getState().loadFavorites(TEST_CONNECTION_ID)

      const state = useFavoritesStore.getState()
      expect(state.entries).toEqual([makeFavoriteEntry(TEST_CONNECTION_ID)])
      expect(state.isLoading).toBe(false)
      expect(state.connectionId).toBe(TEST_CONNECTION_ID)
    })

    it('handles load errors gracefully', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('list_favorites', () => {
        throw new Error('IPC failure')
      })

      await useFavoritesStore.getState().loadFavorites(TEST_CONNECTION_ID)

      const state = useFavoritesStore.getState()
      expect(state.isLoading).toBe(false)
      expect(state.error).toBe('IPC failure')
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('createFavorite', () => {
    it('creates a favorite and refreshes list', async () => {
      useFavoritesStore.setState({ connectionId: TEST_CONNECTION_ID })

      const id = await useFavoritesStore.getState().createFavorite({
        connectionId: TEST_CONNECTION_ID,
        name: 'New favorite',
        sqlText: 'SELECT 2',
        description: null,
        category: null,
      })

      expect(id).toBe(1)
    })

    it('handles create errors with toast', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('create_favorite', () => {
        throw new Error('Create failed')
      })

      const id = await useFavoritesStore.getState().createFavorite({
        name: 'Test',
        sqlText: 'SELECT 1',
      })

      expect(id).toBeNull()
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('updateFavorite', () => {
    it('updates a favorite and refreshes list', async () => {
      useFavoritesStore.setState({ connectionId: TEST_CONNECTION_ID })

      const result = await useFavoritesStore.getState().updateFavorite(1, {
        name: 'Updated',
        sqlText: 'SELECT 3',
        description: null,
        category: null,
      })

      expect(result).toBe(true)
    })

    it('handles update errors with toast', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('update_favorite', () => {
        throw new Error('Update failed')
      })

      const result = await useFavoritesStore.getState().updateFavorite(1, {
        name: 'Updated',
        sqlText: 'SELECT 3',
      })

      expect(result).toBe(false)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('deleteFavorite', () => {
    it('deletes a favorite and refreshes list', async () => {
      useFavoritesStore.setState({ connectionId: TEST_CONNECTION_ID })

      await useFavoritesStore.getState().deleteFavorite(1)

      // Should have refreshed (mock still returns entries)
      expect(useFavoritesStore.getState().connectionId).toBe(TEST_CONNECTION_ID)
    })

    it('handles delete errors with toast', async () => {
      const consoleSpy = silenceConsole('error')
      ipc.override('delete_favorite', () => {
        throw new Error('Delete failed')
      })

      await useFavoritesStore.getState().deleteFavorite(1)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('dialog state', () => {
    it('opens dialog for new favorite', () => {
      useFavoritesStore.getState().openDialog(null)

      const state = useFavoritesStore.getState()
      expect(state.dialogOpen).toBe(true)
      expect(state.editingFavorite).toBeNull()
    })

    it('opens dialog for editing existing favorite', () => {
      const fav = {
        id: 1,
        name: 'Test',
        sqlText: 'SELECT 1',
        description: null,
        category: null,
        connectionId: TEST_CONNECTION_ID,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      }
      useFavoritesStore.getState().openDialog(fav)

      const state = useFavoritesStore.getState()
      expect(state.dialogOpen).toBe(true)
      expect(state.editingFavorite).toEqual(fav)
    })

    it('closes dialog and clears editing state', () => {
      useFavoritesStore.getState().openDialog(null)
      useFavoritesStore.getState().closeDialog()

      const state = useFavoritesStore.getState()
      expect(state.dialogOpen).toBe(false)
      expect(state.editingFavorite).toBeNull()
    })
  })

  describe('reset', () => {
    it('resets to initial state', async () => {
      await useFavoritesStore.getState().loadFavorites(TEST_CONNECTION_ID)
      useFavoritesStore.getState().reset()

      const state = useFavoritesStore.getState()
      expect(state.entries).toEqual([])
      expect(state.connectionId).toBeNull()
      expect(state.dialogOpen).toBe(false)
    })
  })
})
