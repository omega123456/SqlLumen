import { vi } from 'vitest'
import { useShortcutStore } from '../../../../stores/shortcut-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { resetWorkspaceStore, seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { useQueryStore, type TabQueryState } from '../../../../stores/query-store'
import {
  useObjectEditorStore,
  type ObjectEditorStore,
  type ObjectEditorTabState,
} from '../../../../stores/object-editor-store'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { useCommandPaletteRecentsStore } from '../../../../stores/command-palette-recents-store'
import { resetConnectionStore } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { objectEditorTab, queryTab } from '../../../helpers/workspace-tab-fixtures'
import { useSessionRestoreStore } from '../../../../stores/session-restore-store'

export type WorkspaceStore = ReturnType<typeof useWorkspaceStore.getState>
export type QueryStore = ReturnType<typeof useQueryStore.getState>

export function setUpAppLayoutTest(): void {
  resetConnectionStore()
  useSessionRestoreStore.setState({ isRestoring: false, hasRestoreSettled: false })
  useCommandPaletteStore.setState({ isOpen: false })
  useCommandPaletteRecentsStore.setState({
    recentsByProfile: {},
    isInitialized: false,
    initializeFromBackend: vi.fn(() => Promise.resolve()),
  })
  useShortcutStore.getState()._actions = {}
  resetWorkspaceStore()
}

export function setActiveQueryEditorTab(tabStateOverrides: Partial<TabQueryState> = {}) {
  seedActiveWorkspaceTab(queryTab(TEST_TAB_ID, 'Q1'))

  useQueryStore.setState({
    tabs: {
      [TEST_TAB_ID]: {
        ...useQueryStore.getState().getTabState(TEST_TAB_ID),
        content: 'SELECT 1;\nSELECT 2;',
        selectedText: '',
        cursorPosition: { lineNumber: 1, column: 1 },
        tabStatus: 'idle',
        results: [],
        ...tabStateOverrides,
      },
    },
  })
}

export function setObjectEditorTab(
  overrides: Partial<ObjectEditorTabState>,
  saveBodyMock: ObjectEditorStore['saveBody']
): void {
  seedActiveWorkspaceTab(
    objectEditorTab(TEST_TAB_ID, {
      label: 'myview',
      databaseName: 'test',
      objectName: 'myview',
    })
  )
  useObjectEditorStore.setState({
    tabs: {
      [TEST_TAB_ID]: {
        connectionId: TEST_CONNECTION_ID,
        database: 'test',
        objectName: 'myview',
        objectType: 'view',
        mode: 'alter',
        content: '',
        originalContent: '',
        isLoading: false,
        isSaving: false,
        error: null,
        pendingNavigationAction: null,
        savedObjectName: null,
        ...overrides,
      },
    },
    saveBody: saveBodyMock,
  })
}
