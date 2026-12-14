import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { attachSelection } from '../../../stores/ai-store/attachments'
import { makeAttachedSelection, seedConnectionSession } from '../../helpers/ai-test-utils'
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

describe('useWorkspaceStore — assistant attachment detachment and recency', () => {
  beforeEach(() => {
    ipc.override('evict_results', () => null)
  })

  it('closeTab detaches origin-bound attachments without deleting connection chats', () => {
    const tabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const snapshot = seedConnectionSession(TEST_CONNECTION_ID)
    const selection = makeAttachedSelection({ tabId: tabId })
    attachSelection({ connectionId: TEST_CONNECTION_ID, selection: selection })
    useAssistantStore.setState({ chatAttachments: { [snapshot.chats[0].chat]: selection } })

    useWorkspaceStore.getState().closeTab(TEST_CONNECTION_ID, tabId)

    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toBeUndefined()
    expect(useAssistantStore.getState().chatAttachments[snapshot.chats[0].chat]).toBeUndefined()
    expect(useAssistantStore.getState().connections[TEST_CONNECTION_ID]?.snapshot.chats).toEqual(
      snapshot.chats
    )
  })

  it('forceCloseTab and clearConnectionTabs detach attachments while keeping session chat list', () => {
    const tabId1 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const tabId2 = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    seedConnectionSession(TEST_CONNECTION_ID)
    attachSelection({
      connectionId: TEST_CONNECTION_ID,
      selection: makeAttachedSelection({ tabId: tabId1 }),
    })

    useWorkspaceStore.getState().forceCloseTab(TEST_CONNECTION_ID, tabId1)
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toBeUndefined()

    attachSelection({
      connectionId: TEST_CONNECTION_ID,
      selection: makeAttachedSelection({ tabId: tabId2 }),
    })
    useWorkspaceStore.getState().clearConnectionTabs(TEST_CONNECTION_ID)
    expect(useAssistantStore.getState().pendingAttachments[TEST_CONNECTION_ID]).toBeUndefined()
  })

  it('closeTabsByDatabase and closeTabsByObject detach removed tab attachments', () => {
    useWorkspaceStore
      .getState()
      .openTab(makeTab({ databaseName: 'db1', objectName: 'a', label: 'a' }))
    const dbTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useAssistantStore.setState({
      chatAttachments: { 'chat-db': makeAttachedSelection({ tabId: dbTabId }) },
    })

    useWorkspaceStore.getState().closeTabsByDatabase(TEST_CONNECTION_ID, 'db1')
    expect(useAssistantStore.getState().chatAttachments['chat-db']).toBeUndefined()

    useWorkspaceStore.getState().openTab(makeTab({ objectName: 'users', label: 'users data' }))
    const objTabId = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID][0].id
    useAssistantStore.setState({
      chatAttachments: { 'chat-obj': makeAttachedSelection({ tabId: objTabId }) },
    })

    useWorkspaceStore
      .getState()
      .closeTabsByObject(TEST_CONNECTION_ID, { databaseName: 'mydb', objectName: 'users' })
    expect(useAssistantStore.getState().chatAttachments['chat-obj']).toBeUndefined()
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
