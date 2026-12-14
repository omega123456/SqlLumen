import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { requireTabOfType } from '../../helpers/workspace-test-utils'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { attachSelection } from '../../../stores/ai-store/attachments'
import { makeAttachedSelection, seedConnectionSession } from '../../helpers/ai-test-utils'
import { PAST_PINNED_TABS_INDEX, PINNED_TAB_COUNT } from './store.fixtures'
import {
  setUpWorkspaceStoreTest,
  setBottomPanelEnabled,
  makeTab,
  makeDesignerTab,
  makeObjectEditorTab,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

describe('useWorkspaceStore — reorderWorkspaceTab', () => {
  it('reorders movable tabs while keeping pinned tabs fixed', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const thirdQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q3')

    useWorkspaceStore.getState().reorderWorkspaceTab(TEST_CONNECTION_ID, thirdQueryTabId, 0)

    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].type).toBe('history')
    expect(tabs[1].type).toBe('processlist')
    expect(tabs.slice(PINNED_TAB_COUNT).map((tab) => tab.id)).toEqual([
      thirdQueryTabId,
      firstQueryTabId,
      secondQueryTabId,
    ])
    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
      thirdQueryTabId
    )
  })

  it('ignores pinned tab reorder requests', () => {
    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID, false)
    useWorkspaceStore.getState().openProcessListTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    const before = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
    const historyId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'history')?.id

    if (!historyId) {
      throw new Error('Expected history tab id')
    }

    useWorkspaceStore
      .getState()
      .reorderWorkspaceTab(TEST_CONNECTION_ID, historyId, PAST_PINNED_TABS_INDEX)
    const after = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].map((tab) => tab.id)
    expect(after).toEqual(before)
  })

  it('preserves connection assistant state and attachments after rename and reorder', () => {
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    const snapshot = seedConnectionSession(TEST_CONNECTION_ID)
    const selection = makeAttachedSelection({ tabId: firstQueryTabId })
    attachSelection({ connectionId: TEST_CONNECTION_ID, selection: selection })

    useWorkspaceStore.getState().renameQueryTab(TEST_CONNECTION_ID, firstQueryTabId, 'Renamed Q1')
    useWorkspaceStore
      .getState()
      .reorderWorkspaceTab(TEST_CONNECTION_ID, firstQueryTabId, PAST_PINNED_TABS_INDEX)

    expect(useAssistantStore.getState().connections[TEST_CONNECTION_ID]?.snapshot.chats).toEqual(
      snapshot.chats
    )
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toEqual(selection)
  })

  it('keeps scoped table-data children grouped with their parent query tab in bottom-panel mode', () => {
    setBottomPanelEnabled(true)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q1')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Q2')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'orders', label: 'orders' }))

    useWorkspaceStore.getState().reorderWorkspaceTab(TEST_CONNECTION_ID, secondQueryTabId, 0)

    const currentTabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    const secondTableTab = requireDefined(
      currentTabs.find(
        (tab) => tab.type === 'table-data' && tab.parentQueryTabId === secondQueryTabId
      ),
      'second scoped table tab'
    )
    const firstTableTab = requireDefined(
      currentTabs.find(
        (tab) => tab.type === 'table-data' && tab.parentQueryTabId === firstQueryTabId
      ),
      'first scoped table tab'
    )

    expect(currentTabs.map((tab) => tab.id)).toEqual([
      secondQueryTabId,
      secondTableTab.id,
      firstQueryTabId,
      firstTableTab.id,
    ])
  })
})

describe('useWorkspaceStore — updateTabDatabase', () => {
  it('renames database in tab identifiers', () => {
    useWorkspaceStore.getState().openTab(makeTab({ databaseName: 'olddb', label: 'olddb.users' }))
    useWorkspaceStore.getState().updateTabDatabase(TEST_CONNECTION_ID, 'olddb', 'newdb')

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(requireTabOfType(tabs[0], 'table-data').databaseName).toBe('newdb')
    expect(tabs[0].label).toBe('users')
  })
})

describe('useWorkspaceStore — updateTabObject', () => {
  it('renames object in tab identifiers', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ objectName: 'old_table', label: 'mydb.old_table' }))
    useWorkspaceStore.getState().updateTabObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      oldObjectName: 'old_table',
      newObjectName: 'new_table',
    })

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(requireTabOfType(tabs[0], 'table-data').objectName).toBe('new_table')
    expect(tabs[0].label).toBe('new_table')
  })
})

describe('useWorkspaceStore — table-data tab label should only show object name', () => {
  it('updateTabObject sets label to only objectName for table-data tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'old_table', label: 'old_table' }))
    useWorkspaceStore.getState().updateTabObject(TEST_CONNECTION_ID, {
      databaseName: 'mydb',
      oldObjectName: 'old_table',
      newObjectName: 'new_table',
    })

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].label).toBe('new_table')
  })

  it('updateTabDatabase sets label to only objectName for table-data tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ databaseName: 'olddb', label: 'users' }))
    useWorkspaceStore.getState().updateTabDatabase(TEST_CONNECTION_ID, 'olddb', 'newdb')

    const state = useWorkspaceStore.getState()
    const tabs = state.tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs[0].label).toBe('users')
  })
})

describe('useWorkspaceStore — updateTableDesignerTab', () => {
  it('updateTableDesignerTab updates mode and objectName on a table-designer tab', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateTableDesignerTab(tabId, {
      mode: 'create',
      objectName: 'accounts',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-designer'
    )
    expect(tab.mode).toBe('create')
    expect(tab.objectName).toBe('accounts')
    expect(tab.label).toBe('accounts')
  })

  it('updateTableDesignerTab does not affect non-designer tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateTableDesignerTab(tabId, {
      mode: 'create',
      objectName: 'accounts',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-data'
    )
    expect(tab.objectName).toBe('users')
    expect(tab.label).toBe('users')
  })
})

describe('useWorkspaceStore — updateObjectEditorTab', () => {
  it('updates objectName, mode, and label on an object-editor tab', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      objectName: 'renamed_proc',
      mode: 'alter',
      label: 'Stored Procedure: renamed_proc',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'object-editor'
    )
    expect(tab.objectName).toBe('renamed_proc')
    expect(tab.mode).toBe('alter')
    expect(tab.label).toBe('Stored Procedure: renamed_proc')
  })

  it('does not affect non-object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      objectName: 'renamed',
      label: 'renamed',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'table-data'
    )
    expect(tab.objectName).toBe('users')
    expect(tab.label).toBe('users')
  })

  it('preserves existing label if no label in partial', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useWorkspaceStore.getState().updateObjectEditorTab(tabId, {
      mode: 'alter',
    })

    const tab = requireTabOfType(
      useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0],
      'object-editor'
    )
    expect(tab.mode).toBe('alter')
    expect(tab.label).toBe('Stored Procedure: my_proc')
  })
})
