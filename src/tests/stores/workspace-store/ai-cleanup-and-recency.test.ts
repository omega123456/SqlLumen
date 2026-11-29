import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { ipc } from '../../ipc-mock'
import {
  setUpWorkspaceStoreTest,
  setBottomPanelEnabled,
  makeTab,
  makeSchemaTab,
} from './test-helpers'

beforeEach(() => {
  setUpWorkspaceStoreTest()
})

// ---------------------------------------------------------------------------
// AI store cleanup integration
// ---------------------------------------------------------------------------

describe('useWorkspaceStore — AI store cleanup', () => {
  beforeEach(() => {
    ipc.override('evict_results', () => null)
  })

  it('closeTab on query-editor tab cleans up AI store state', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    // Set up AI state for the tab
    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState({
          messages: [{ id: '1', role: 'user', content: 'hello', timestamp: 1 }],
          isPanelOpen: true,
        }),
      },
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    // AI state should be cleaned up
    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('forceCloseTab cleans up AI store state', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId)

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('clearConnectionTabs cleans up AI store state for all tabs', () => {
    const tabId1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const tabId2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    useAiStore.setState({
      tabs: {
        [tabId1]: makeAiTabState({ isPanelOpen: true }),
        [tabId2]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)

    expect(useAiStore.getState().tabs[tabId1]).toBeUndefined()
    expect(useAiStore.getState().tabs[tabId2]).toBeUndefined()
  })

  it('closeTabsByDatabase cleans up AI store state for affected tabs', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db1', objectName: 'a', label: 'a' }))
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('closeTabsByObject cleans up AI store state for affected tabs', () => {
    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users data' }))
    const tabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    useAiStore.setState({
      tabs: {
        [tabId]: makeAiTabState(),
      },
    })

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })

    expect(useAiStore.getState().tabs[tabId]).toBeUndefined()
  })

  it('tracks runtime stack recency for non-pinned top-level tabs only', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')

    useWorkspaceStore.getState().openTab(makeSchemaTab({ objectName: 'orders', label: 'orders' }))
    const schemaTabId = useWorkspaceStore
      .getState()
      .tabsByConnection[TEST_CONNECTION_ID].find((tab) => tab.type === 'schema-info')?.id

    useWorkspaceStore.getState().openHistoryTab(TEST_CONNECTION_ID)

    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      queries: queryTabId,
      schema: schemaTabId,
    })
  })

  it('cleans up stale stack recency when tabs close or connection state clears', () => {
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      queries: queryTabId,
    })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, queryTabId)
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({})

    useWorkspaceStore.getState().openTab(makeSchemaTab())
    const schemaTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toEqual({
      schema: schemaTabId,
    })

    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)
    expect(
      useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]
    ).toBeUndefined()
  })

  it('remaps table stack recency when scope normalization removes a scoped duplicate', () => {
    useWorkspaceStore.getState().openTab(makeTab())
    const standaloneTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id

    setBottomPanelEnabled(true)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID, 'Query 1')
    useWorkspaceStore.getState().openTab(makeTab())

    setBottomPanelEnabled(false)
    useWorkspaceStore.getState().normalizeTableDataTabScopes()

    expect(useWorkspaceStore.getState().stackRecencyByConnection[TEST_CONNECTION_ID]).toMatchObject(
      {
        tables: standaloneTabId,
      }
    )
  })
})
