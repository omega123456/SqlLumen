import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { rowsOf } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { useObjectEditorStore } from '../../../stores/object-editor-store'
import { useQueryStore } from '../../../stores/query-store'
import { resetAssistantStore } from '../../../stores/ai-store/sessions'
import { VISIBLE_SESSION_RESTORED_ROWS } from './store.fixtures'
import {
  setUpWorkspaceStoreTest,
  tabSummaries,
  makeTab,
  makeDesignerTab,
  makeObjectEditorTab,
  seedEvictedQueryBehindTableTab,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

describe('useWorkspaceStore — forceCloseTab', () => {
  it('forceCloseTab calls tableDesignerStore.cleanupTab', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useTableDesignerStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
  })

  it('forceCloseTab calls objectEditorStore.cleanupTab for object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useObjectEditorStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toEqual([])
  })

  it('runs activation lifecycle for the tab revealed by forceCloseTab', async () => {
    const evictedInactiveSince = 456
    const { queryTabId, tableTabId } = seedEvictedQueryBehindTableTab({
      queryId: 'query-restore-on-force-close',
      inactiveSince: evictedInactiveSince,
      restoredRows: VISIBLE_SESSION_RESTORED_ROWS,
    })

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tableTabId)

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(
        queryTabId
      )
      expect(useQueryStore.getState().tabs[queryTabId].results[0].view.residency.rows).toEqual({
        status: 'resident',
        isActive: true,
        inactiveSince: null,
      })
      expect(rowsOf(queryTabId)).toEqual(VISIBLE_SESSION_RESTORED_ROWS)
    })
  })

  it('keeps focus in the same stack when force-closing an active query in mixed flat order', () => {
    const queryOneId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users' }))
    const queryTwoId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 2')

    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryOneId)
    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, queryOneId)

    expect(useWorkspaceStore.getState().activeTabByConnection[TEST_CONNECTION_ID]).toBe(queryTwoId)
  })
})

describe('useWorkspaceStore — clearConnectionTabs', () => {
  it('clearConnectionTabs calls tableDesignerStore.cleanupTab for designer tabs', () => {
    useWorkspaceStore.getState().openTab(makeDesignerTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useTableDesignerStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
  })

  it('clearConnectionTabs calls objectEditorStore.cleanupTab for object-editor tabs', () => {
    useWorkspaceStore.getState().openTab(makeObjectEditorTab())
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    const cleanupSpy = vi.spyOn(useObjectEditorStore.getState(), 'cleanupTab')

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(cleanupSpy).toHaveBeenCalledWith(tabId)
    expect(useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]).toBeUndefined()
  })
})

describe('process list tabs', () => {
  const CONN = TEST_CONNECTION_ID

  beforeEach(() => {
    resetWorkspaceStore()
    resetAssistantStore()
  })

  describe('openProcessListTab', () => {
    it('creates a processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([{ type: 'processlist', label: 'Process list' }])
      expect(tabs[0].type).toBe('processlist')
      expect(tabs[0].label).toBe('Process list')
      expect(tabs[0].id).toBe(`processlist-${CONN}`)
    })

    it('is singleton — does not create duplicate', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([{ type: 'processlist', label: 'Process list' }])
    })

    it('inserts after history tab', () => {
      useWorkspaceStore.getState().openHistoryTab(CONN, false)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabSummaries(tabs)).toEqual([
        { type: 'history', label: 'History' },
        { type: 'processlist', label: 'Process list' },
      ])
      expect(tabs[0].type).toBe('history')
      expect(tabs[1].type).toBe('processlist')
    })

    it('inserts at position 0 when no history tab', () => {
      useWorkspaceStore.getState().openQueryTab(CONN)
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabs = useWorkspaceStore.getState().tabsByConnection[CONN]
      expect(tabs[0].type).toBe('processlist')
      expect(tabs[1].type).toBe('query-editor')
    })
  })

  describe('closeTab guards for processlist', () => {
    it('closeTab does not close processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabId = useWorkspaceStore.getState().tabsByConnection[CONN][0].id
      useWorkspaceStore.getState().closeTab(CONN, tabId)
      expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[CONN])).toEqual([
        { type: 'processlist', label: 'Process list' },
      ])
    })

    it('forceCloseTab does not close processlist tab', () => {
      useWorkspaceStore.getState().openProcessListTab(CONN)
      const tabId = useWorkspaceStore.getState().tabsByConnection[CONN][0].id
      useWorkspaceStore.getState().forceCloseTab(CONN, tabId)
      expect(tabSummaries(useWorkspaceStore.getState().tabsByConnection[CONN])).toEqual([
        { type: 'processlist', label: 'Process list' },
      ])
    })
  })
})
