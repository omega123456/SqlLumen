import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { resetStores, defaultMeta } from './test-helpers'

beforeEach(() => {
  resetStores()
})
afterEach(() => {
  resetStores()
})

describe('ObjectEditorStore', () => {
  describe('initTab', () => {
    it('sets up correct initial state', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)

      const tab = useObjectEditorStore.getState().tabs[TEST_TAB_ID]
      expect(tab).toBeDefined()
      expect(tab.connectionId).toBe(TEST_CONNECTION_ID)
      expect(tab.database).toBe('test_db')
      expect(tab.objectName).toBe('my_proc')
      expect(tab.objectType).toBe('procedure')
      expect(tab.mode).toBe('alter')
      expect(tab.content).toBe('')
      expect(tab.originalContent).toBe('')
      expect(tab.isLoading).toBe(false)
      expect(tab.isSaving).toBe(false)
      expect(tab.error).toBeNull()
      expect(tab.pendingNavigationAction).toBeNull()
      expect(tab.savedObjectName).toBeNull()
    })

    it('does not overwrite existing tab state', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      store.setContent(TEST_TAB_ID, 'modified content')

      store.initTab(TEST_TAB_ID, { ...defaultMeta, objectName: 'different' })

      const tab = useObjectEditorStore.getState().tabs[TEST_TAB_ID]
      expect(tab.content).toBe('modified content')
      expect(tab.objectName).toBe('my_proc')
    })
  })

  describe('setContent', () => {
    it('updates content for a tab', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      store.setContent(TEST_TAB_ID, 'SELECT 1')

      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID].content).toBe('SELECT 1')
    })
  })

  describe('isDirty', () => {
    it('returns false when content equals originalContent', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)

      expect(store.isDirty(TEST_TAB_ID)).toBe(false)
    })

    it('returns true when content differs from originalContent', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      store.setContent(TEST_TAB_ID, 'modified')

      expect(useObjectEditorStore.getState().isDirty(TEST_TAB_ID)).toBe(true)
    })

    it('returns false for non-existent tab', () => {
      expect(useObjectEditorStore.getState().isDirty('nonexistent')).toBe(false)
    })
  })

  describe('loadBody', () => {
    it('fetches body from IPC in alter mode', async () => {
      ipc.override('get_object_body', () => 'CREATE PROCEDURE body...')

      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      await store.loadBody(TEST_TAB_ID)

      const tab = useObjectEditorStore.getState().tabs[TEST_TAB_ID]
      expect(tab.content).toBe('CREATE PROCEDURE body...')
      expect(tab.originalContent).toBe('CREATE PROCEDURE body...')
      expect(tab.isLoading).toBe(false)
      expect(tab.error).toBeNull()
    })

    it('loads template in create mode', async () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, { ...defaultMeta, mode: 'create' })
      await store.loadBody(TEST_TAB_ID)

      const tab = useObjectEditorStore.getState().tabs[TEST_TAB_ID]
      expect(tab.content).toContain('CREATE PROCEDURE')
      expect(tab.content).toContain('`test_db`')
      expect(tab.originalContent).toBe(tab.content)
      expect(tab.isLoading).toBe(false)
      expect(tab.error).toBeNull()
    })

    it('sets error state on IPC failure', async () => {
      ipc.override('get_object_body', () => {
        throw new Error('Connection lost')
      })

      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      await store.loadBody(TEST_TAB_ID)

      const tab = useObjectEditorStore.getState().tabs[TEST_TAB_ID]
      expect(tab.isLoading).toBe(false)
      expect(tab.error).toBe('Connection lost')
    })

    it('sets isLoading true during fetch in alter mode', async () => {
      let loadingDuringFetch = false
      ipc.override('get_object_body', () => {
        loadingDuringFetch = useObjectEditorStore.getState().tabs[TEST_TAB_ID]?.isLoading ?? false
        return 'body'
      })

      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      await store.loadBody(TEST_TAB_ID)

      expect(loadingDuringFetch).toBe(true)
    })

    it('does nothing for non-existent tab', async () => {
      await useObjectEditorStore.getState().loadBody('nonexistent')
      // No error thrown
    })

    it('handles tab closed during fetch', async () => {
      ipc.override('get_object_body', async () => {
        // Simulate tab being closed during IPC
        useObjectEditorStore.getState().cleanupTab(TEST_TAB_ID)
        return 'body'
      })

      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      await store.loadBody(TEST_TAB_ID)

      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
    })
  })

  describe('cleanupTab', () => {
    it('removes tab state', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID]).toBeDefined()

      store.cleanupTab(TEST_TAB_ID)
      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
    })
  })

  describe('requestNavigationAction', () => {
    it('sets pendingNavigationAction', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      const action = vi.fn()
      store.requestNavigationAction(TEST_TAB_ID, action)

      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction).toBe(action)
    })
  })

  describe('clearPendingAction', () => {
    it('clears pending action and executes it', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      const action = vi.fn()
      store.requestNavigationAction(TEST_TAB_ID, action)

      useObjectEditorStore.getState().clearPendingAction(TEST_TAB_ID)

      expect(action.mock.calls).toEqual([[]])
      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction).toBeNull()
    })

    it('does nothing for non-existent tab', () => {
      useObjectEditorStore.getState().clearPendingAction('nonexistent')
      // No error thrown
    })

    it('handles tab with no pending action', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)

      useObjectEditorStore.getState().clearPendingAction(TEST_TAB_ID)

      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction).toBeNull()
    })
  })

  describe('cancelPendingAction', () => {
    it('clears pending action without executing it', () => {
      const store = useObjectEditorStore.getState()
      store.initTab(TEST_TAB_ID, defaultMeta)
      const action = vi.fn()
      store.requestNavigationAction(TEST_TAB_ID, action)

      useObjectEditorStore.getState().cancelPendingAction(TEST_TAB_ID)

      expect(action).not.toHaveBeenCalled()
      expect(useObjectEditorStore.getState().tabs[TEST_TAB_ID].pendingNavigationAction).toBeNull()
    })
  })
})
