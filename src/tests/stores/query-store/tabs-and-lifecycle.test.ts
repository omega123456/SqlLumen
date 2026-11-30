import { describe, it, expect, beforeEach } from 'vitest'
import { useQueryStore, activeQuerySurfaceRef } from '../../../stores/query-store'
import { useTableDataStore } from '../../../stores/table-data-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { flat, makeTabState } from '../../helpers/query-test-utils'
import { seedResidentTableTab } from '../../helpers/table-data-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { patchResult, registerQueryStoreSetup } from '../../helpers/query-store-fixtures'
import { registerQueryTab } from './test-helpers'
import { INITIAL_CURSOR_POSITION, UPDATED_CURSOR_POSITION } from './tabs-and-lifecycle.fixtures'

const INACTIVE_SINCE_MS = 123

registerQueryStoreSetup()

describe('useQueryStore — getTabState', () => {
  it('returns the default tab state and flat view for an unknown tab', () => {
    const state = useQueryStore.getState().getTabState('unknown')
    expect(state.tabStatus).toBe('idle')
    expect(state.content).toBe('')
    expect(state.activeBottomPanelItem).toEqual({ type: 'result' })
    expect(state.executionStartedAt).toBeNull()
    expect(state.isCancelling).toBe(false)
    expect(state.wasCancelled).toBe(false)

    const unknownTab = flat('unknown')
    expect(unknownTab.view.slot.columns).toEqual([])
    expect(unknownTab.view.mode).toBe('grid')
    expect(unknownTab.view.spec.sort).toBeNull()
    expect(unknownTab.view.selection.rowIndex).toBeNull()
    expect(unknownTab.view.prompts.isExportOpen).toBe(false)
    expect(unknownTab.lastExecutedSql).toBeNull()
  })
})

describe('useQueryStore — activeBottomPanelItem', () => {
  function setupBottomPanelQueryTab(options: {
    visible: boolean
    activeBottomPanelItem?: { type: 'table-data'; tabId: string } | { type: 'result' }
  }): void {
    useQueryStore.setState({
      tabs: {
        'tab-bottom-panel': makeTabState({
          content: 'SELECT 1',
          connectionId: TEST_CONNECTION_ID,
          activeBottomPanelItem: options.activeBottomPanelItem ?? { type: 'result' },
        }),
      },
    })
    if (options.visible) {
      resetWorkspaceStore({ visibleConnectionSessionId: TEST_CONNECTION_ID })
      registerQueryTab(TEST_CONNECTION_ID, 'tab-bottom-panel')
      return
    }
    resetWorkspaceStore()
    useWorkspaceStore.setState({
      tabsByConnection: {
        [TEST_CONNECTION_ID]: [
          {
            id: 'tab-bottom-panel',
            type: 'query-editor',
            label: 'Query 1',
            connectionId: TEST_CONNECTION_ID,
          },
          {
            id: 'tab-visible',
            type: 'query-editor',
            label: 'Query 2',
            connectionId: TEST_CONNECTION_ID,
          },
        ],
      },
      activeTabByConnection: { [TEST_CONNECTION_ID]: 'tab-visible' },
    })
  }

  it('sets the active bottom panel item for a tab', () => {
    setupBottomPanelQueryTab({ visible: true })
    seedResidentTableTab('table-tab-1', { isActive: false, inactiveSince: INACTIVE_SINCE_MS })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useQueryStore.getState().getTabState('tab-bottom-panel').activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: 'table-tab-1',
    })
    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: true,
      inactiveSince: null,
    })
  })

  it('does not touch a bottom-panel table-data item when the query tab is hidden', () => {
    setupBottomPanelQueryTab({ visible: false })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useQueryStore.getState().getTabState('tab-bottom-panel').activeBottomPanelItem).toEqual({
      type: 'table-data',
      tabId: 'table-tab-1',
    })
    expect(useTableDataStore.getState().tabs['table-tab-1']).toBeUndefined()
  })

  it('does not activate a hidden bottom-panel table-data item', () => {
    setupBottomPanelQueryTab({ visible: false })
    seedResidentTableTab('table-tab-1', { isActive: false, inactiveSince: INACTIVE_SINCE_MS })

    useQueryStore
      .getState()
      .setActiveBottomPanelItem('tab-bottom-panel', { type: 'table-data', tabId: 'table-tab-1' })

    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: INACTIVE_SINCE_MS,
    })
  })

  it('marks the previous visible table-data item inactive when switching back to results', () => {
    setupBottomPanelQueryTab({
      visible: true,
      activeBottomPanelItem: { type: 'table-data', tabId: 'table-tab-1' },
    })
    seedResidentTableTab('table-tab-1', {
      isActive: true,
      inactiveSince: null,
      viewRowCount: 1,
    })

    useQueryStore.getState().setActiveBottomPanelItem('tab-bottom-panel', { type: 'result' })

    expect(useTableDataStore.getState().tabs['table-tab-1']?.view.residency.rows).toEqual({
      status: 'resident',
      isActive: false,
      inactiveSince: expect.any(Number),
    })
  })
})

describe('useQueryStore — setContent', () => {
  it('updates content for tab', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.content).toBe('SELECT 1')
  })
})

describe('useQueryStore — setFilePath', () => {
  it('updates filePath for tab', () => {
    useQueryStore.getState().setFilePath(TEST_TAB_ID, '/path/to/file.sql')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.filePath).toBe('/path/to/file.sql')
  })
})

describe('useQueryStore — cleanupTab', () => {
  it('removes tab state', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().cleanupTab(TEST_CONNECTION_ID, TEST_TAB_ID)
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
  })
})

describe('useQueryStore — cleanupConnection', () => {
  it('removes all specified tab states', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().setContent('tab-2', 'SELECT 2')
    useQueryStore.getState().cleanupConnection(TEST_CONNECTION_ID, [TEST_TAB_ID, 'tab-2'])
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]).toBeUndefined()
    expect(useQueryStore.getState().tabs['tab-2']).toBeUndefined()
  })
})

describe('useQueryStore — setCursorPosition', () => {
  it('sets cursor position for a tab', () => {
    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, INITIAL_CURSOR_POSITION)
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.cursorPosition).toEqual(INITIAL_CURSOR_POSITION)
  })

  it('updates cursor position for an existing tab', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, { lineNumber: 1, column: 1 })
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.cursorPosition).toEqual({
      lineNumber: 1,
      column: 1,
    })

    useQueryStore.getState().setCursorPosition(TEST_TAB_ID, UPDATED_CURSOR_POSITION)
    expect(useQueryStore.getState().tabs[TEST_TAB_ID]?.cursorPosition).toEqual(
      UPDATED_CURSOR_POSITION
    )
  })
})

describe('useQueryStore — export dialog', () => {
  it('opens and closes the export dialog', () => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
    patchResult(TEST_TAB_ID, {})

    useQueryStore.getState().openExportDialog(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.prompts.isExportOpen).toBe(true)

    useQueryStore.getState().closeExportDialog(activeQuerySurfaceRef(TEST_TAB_ID))
    expect(flat(TEST_TAB_ID).view.prompts.isExportOpen).toBe(false)
  })
})

describe('useQueryStore — setTabStatus', () => {
  beforeEach(() => {
    useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
  })

  it('sets tabStatus to a standard ExecutionStatus', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('success')
  })

  it('sets tabStatus to ai-pending and saves prevTabStatus', () => {
    expect(useQueryStore.getState().getTabState(TEST_TAB_ID).tabStatus).toBe('idle')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-pending')
    expect(state.prevTabStatus).toBe('idle')
  })

  it('preserves prevTabStatus when transitioning from success to ai-pending', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-pending')
    expect(state.prevTabStatus).toBe('success')
  })

  it('does not overwrite prevTabStatus when moving between AI states', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-reviewing')
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('ai-reviewing')
    expect(state.prevTabStatus).toBe('success')
  })

  it('restores from ai-pending to prevTabStatus', () => {
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'success')
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, 'ai-pending')
    const prev = useQueryStore.getState().getTabState(TEST_TAB_ID).prevTabStatus
    useQueryStore.getState().setTabStatus(TEST_TAB_ID, prev)
    const state = useQueryStore.getState().getTabState(TEST_TAB_ID)
    expect(state.tabStatus).toBe('success')
  })
})
