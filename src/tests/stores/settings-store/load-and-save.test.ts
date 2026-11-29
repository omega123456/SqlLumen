import { describe, it, expect, vi } from 'vitest'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../stores/settings-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { useQueryStore } from '../../../stores/query-store'
import { silenceConsole } from '../../helpers/console-test-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'
import { registerSettingsStoreSetup } from './test-helpers'

const { mockGetAllSettings, mockSetSetting } = registerSettingsStoreSetup()

describe('useSettingsStore load and save', () => {
  describe('loadSettings', () => {
    it('loads settings from backend and uses defaults for missing keys', async () => {
      mockGetAllSettings.mockReturnValue({ theme: 'dark', 'editor.fontSize': '18' })

      await useSettingsStore.getState().loadSettings()

      const state = useSettingsStore.getState()
      expect(state.settings).toEqual({ theme: 'dark', 'editor.fontSize': '18' })
      expect(state.isLoading).toBe(false)
      expect(state.isDirty).toBe(false)

      expect(state.getSetting('theme')).toBe('dark')
      expect(state.getSetting('editor.fontSize')).toBe('18')
      expect(state.getSetting('editor.wordWrap')).toBe('false')
      expect(state.getSetting('results.pageSize')).toBe('500')
    })

    it('uses defaults when backend returns empty settings', async () => {
      mockGetAllSettings.mockReturnValue({})

      await useSettingsStore.getState().loadSettings()

      const state = useSettingsStore.getState()
      expect(state.settings).toEqual({})
      expect(state.getSetting('theme')).toBe('system')
      expect(state.getSetting('editor.fontFamily')).toBe('JetBrains Mono')
    })

    it('handles load errors gracefully', async () => {
      const consoleSpy = silenceConsole('error')
      mockGetAllSettings.mockImplementation(() => {
        throw new Error('IPC failure')
      })

      await useSettingsStore.getState().loadSettings()

      const state = useSettingsStore.getState()
      expect(state.isLoading).toBe(false)
      expect(consoleSpy).not.toHaveBeenCalled()
    })
  })

  describe('setPendingChange', () => {
    it('tracks pending changes and updates isDirty', () => {
      useSettingsStore.getState().setPendingChange('theme', 'dark')

      const state = useSettingsStore.getState()
      expect(state.pendingChanges).toEqual({ theme: 'dark' })
      expect(state.isDirty).toBe(true)
    })

    it('overwrites previous pending value for same key', () => {
      const store = useSettingsStore.getState()
      store.setPendingChange('theme', 'dark')
      store.setPendingChange('theme', 'light')

      expect(useSettingsStore.getState().pendingChanges).toEqual({ theme: 'light' })
    })
  })

  describe('getSetting', () => {
    it('returns committed value even when pending change exists', () => {
      useSettingsStore.setState({
        settings: { theme: 'dark' },
        pendingChanges: { theme: 'light' },
      })

      expect(useSettingsStore.getState().getSetting('theme')).toBe('dark')
    })

    it('getSetting returns committed value before save (not pending)', () => {
      useSettingsStore.setState({
        settings: { 'ai.embeddingModel': 'old-model' },
        pendingChanges: {},
        isDirty: false,
      })

      useSettingsStore.getState().setPendingChange('ai.embeddingModel', 'new-model')

      expect(useSettingsStore.getState().getSetting('ai.embeddingModel')).toBe('old-model')
    })

    it('subscription does not fire with new value on setPendingChange before save', () => {
      useSettingsStore.setState({
        settings: { 'ai.embeddingModel': 'old-model' },
        pendingChanges: {},
        isDirty: false,
      })

      const subscriber = vi.fn()
      useSettingsStore.subscribe((state) => {
        subscriber(state.getSetting('ai.embeddingModel'))
      })

      useSettingsStore.getState().setPendingChange('ai.embeddingModel', 'new-model')

      expect(subscriber).not.toHaveBeenCalledWith('new-model')
    })

    it('returns loaded value when no pending change', () => {
      useSettingsStore.setState({
        settings: { theme: 'dark' },
        pendingChanges: {},
      })

      expect(useSettingsStore.getState().getSetting('theme')).toBe('dark')
    })

    it('returns default when neither pending nor loaded', () => {
      expect(useSettingsStore.getState().getSetting('theme')).toBe('system')
    })

    it('returns empty string for unknown keys', () => {
      expect(useSettingsStore.getState().getSetting('unknown.key')).toBe('')
    })

    it('defaults ai.rememberScope to connection', () => {
      expect(SETTINGS_DEFAULTS['ai.rememberScope']).toBe('connection')
      expect(useSettingsStore.getState().getSetting('ai.rememberScope')).toBe('connection')
    })
  })

  describe('save', () => {
    it('calls setSetting IPC for each pending change and clears pendingChanges', async () => {
      useSettingsStore.setState({
        settings: {},
        pendingChanges: { theme: 'dark', 'editor.fontSize': '18' },
        isDirty: true,
      })

      await useSettingsStore.getState().save()

      expect(mockSetSetting.mock.calls).toEqual([
        ['theme', 'dark'],
        ['editor.fontSize', '18'],
      ])

      const state = useSettingsStore.getState()
      expect(state.pendingChanges).toEqual({})
      expect(state.isDirty).toBe(false)
      expect(state.settings.theme).toBe('dark')
      expect(state.settings['editor.fontSize']).toBe('18')
    })

    it('handles partial save failure', async () => {
      silenceConsole('error')
      mockSetSetting.mockImplementation((key: string) => {
        if (key === 'theme') throw new Error('save failed')
        return null
      })

      useSettingsStore.setState({
        settings: {},
        pendingChanges: { theme: 'dark', 'editor.fontSize': '18' },
        isDirty: true,
      })

      await useSettingsStore.getState().save()

      const state = useSettingsStore.getState()
      expect(state.pendingChanges).toEqual({ theme: 'dark' })
      expect(state.isDirty).toBe(true)
      expect(state.settings['editor.fontSize']).toBe('18')
    })

    it('normalizes scoped table-data tabs when the bottom-panel setting is committed off', async () => {
      useSettingsStore.setState({
        settings: { 'results.tableTabsInBottomPanel': 'true' },
        pendingChanges: { 'results.tableTabsInBottomPanel': 'false' },
        isDirty: true,
      })

      const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().openTab({
        type: 'table-data',
        label: 'users',
        connectionId: TEST_CONNECTION_ID,
        databaseName: TEST_DATABASE,
        objectName: 'users',
        objectType: 'table',
      })

      const scopedTabBeforeSave = useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID]?.find((tab) => tab.type === 'table-data')
      expect(scopedTabBeforeSave?.parentQueryTabId).toBe(queryTabId)

      await useSettingsStore.getState().save()

      const normalizedTableTab = useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID]?.find((tab) => tab.type === 'table-data')
      expect(normalizedTableTab?.parentQueryTabId).toBeUndefined()
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        normalizedTableTab?.id
      )
      expect(useQueryStore.getState().getTabState(queryTabId).activeBottomPanelItem).toEqual({
        type: 'table-data',
        tabId: normalizedTableTab?.id,
      })
      expect(useSettingsStore.getState().settings['results.tableTabsInBottomPanel']).toBe('false')
    })
  })

  describe('discard', () => {
    it('reverts pending changes to loaded values', () => {
      useSettingsStore.setState({
        settings: { theme: 'dark' },
        pendingChanges: { theme: 'light', 'editor.fontSize': '20' },
        isDirty: true,
      })

      useSettingsStore.getState().discard()

      const state = useSettingsStore.getState()
      expect(state.pendingChanges).toEqual({})
      expect(state.isDirty).toBe(false)
      expect(state.getSetting('theme')).toBe('dark')
    })
  })

  describe('resetSection', () => {
    it('resets keys for a section to defaults in pendingChanges', () => {
      useSettingsStore.setState({
        settings: { 'editor.fontSize': '18', 'editor.wordWrap': 'true' },
        pendingChanges: {},
        isDirty: false,
      })

      useSettingsStore.getState().resetSection('editor')

      const state = useSettingsStore.getState()
      expect(state.isDirty).toBe(true)

      expect(state.pendingChanges['editor.fontFamily']).toBe(SETTINGS_DEFAULTS['editor.fontFamily'])
      expect(state.pendingChanges['editor.fontSize']).toBe(SETTINGS_DEFAULTS['editor.fontSize'])
      expect(state.pendingChanges['editor.lineHeight']).toBe(SETTINGS_DEFAULTS['editor.lineHeight'])
      expect(state.pendingChanges['editor.wordWrap']).toBe(SETTINGS_DEFAULTS['editor.wordWrap'])
      expect(state.pendingChanges['editor.minimap']).toBe(SETTINGS_DEFAULTS['editor.minimap'])
      expect(state.pendingChanges['editor.lineNumbers']).toBe(
        SETTINGS_DEFAULTS['editor.lineNumbers']
      )
      expect(state.pendingChanges['editor.autocompleteBackticks']).toBe(
        SETTINGS_DEFAULTS['editor.autocompleteBackticks']
      )
    })

    it('resets general section keys to defaults', () => {
      useSettingsStore.setState({
        settings: { theme: 'dark' },
        pendingChanges: {},
        isDirty: false,
      })

      useSettingsStore.getState().resetSection('general')

      const state = useSettingsStore.getState()
      expect(state.pendingChanges.theme).toBe('system')
      expect(state.pendingChanges['session.restore']).toBe('true')
    })
  })
})
