import { beforeEach, describe, expect, it } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  applySnapshot,
  askQuestion,
  connectionForSession,
  dismissConnectionError,
  ensureConnectionChat,
  evidenceKey,
  forgetConnection,
  newChat,
  refreshAllConnections,
  refreshConnection,
  removeChat,
  resetAssistantStore,
  selectChat,
  selectedChatOf,
  setDraft,
  stopChatTurn,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { attachSelection } from '../../../stores/ai-store/attachments'
import {
  APPROVAL_1,
  APPROVAL_2,
  ATTACHED_SELECTION_FIXTURE,
  CHAT_1,
  CHAT_1_SNAPSHOT,
  CHAT_2,
  CONN_A,
  CONN_B,
  OP_1,
  OP_2,
  RECORDED_RESULT_FIXTURE,
  SESSION_A,
  SESSION_A_SNAPSHOT,
  SESSION_B,
  SESSION_B_SNAPSHOT,
  TURN_1,
  UPDATED_SELECTION_FIXTURE,
} from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
})

describe('ai-store/sessions', () => {
  it('applies snapshots per connection while preserving other sessions and selections', () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    applySnapshot({ connectionId: CONN_B, snapshot: SESSION_B_SNAPSHOT })

    expect(connectionForSession(SESSION_A)).toBe(CONN_A)
    expect(connectionForSession(SESSION_B)).toBe(CONN_B)
    expect(selectedChatOf(CONN_A)?.chat).toBe(CHAT_2)
    expect(selectedChatOf(null)).toBeNull()

    selectChat(CONN_A, CHAT_1)
    expect(selectedChatOf(CONN_A)?.chat).toBe(CHAT_1)

    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    expect(selectedChatOf(CONN_A)?.chat).toBe(CHAT_1)
    expect(Object.keys(useAssistantStore.getState().approvals).sort()).toEqual([
      APPROVAL_1,
      APPROVAL_2,
    ])
    expect(Object.keys(useAssistantStore.getState().operations).sort()).toEqual([OP_1, OP_2])
  })

  it('creates a chat when a session has none or loses its last one, and refreshes all connections', async () => {
    const emptySnapshot = { ...SESSION_A_SNAPSHOT, chats: [] }
    ipc.override('assistant_session_snapshot', () => emptySnapshot)
    ipc.override('assistant_create_chat', () => ({
      ...SESSION_A_SNAPSHOT,
      chats: [CHAT_1_SNAPSHOT],
    }))

    await ensureConnectionChat(CONN_A)

    expect(ipc.payloads('assistant_create_chat')).toEqual([{ session: SESSION_A, title: null }])
    expect(selectedChatOf(CONN_A)?.chat).toBe(CHAT_1)

    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)
    await refreshAllConnections()
    expect(
      useAssistantStore.getState().connections[CONN_A]?.snapshot.chats.map((chat) => chat.chat)
    ).toEqual([CHAT_1, CHAT_2])

    ipc.override('assistant_delete_chat', () => emptySnapshot)
    await removeChat(CONN_A, CHAT_1)
    expect(ipc.payloads('assistant_create_chat')).toEqual([
      { session: SESSION_A, title: null },
      { session: SESSION_A, title: null },
    ])
    expect(selectedChatOf(CONN_A)?.chat).toBe(CHAT_1)
  })

  it('sends turns with pending attachment, clears errors, stops turns and reports failures', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    setDraft(CONN_A, 'Why did orders fail?')
    attachSelection({ connectionId: CONN_A, selection: ATTACHED_SELECTION_FIXTURE })
    ipc.override('assistant_send_turn', () => ({
      turn: TURN_1,
      snapshot: SESSION_A_SNAPSHOT,
    }))

    const sent = await askQuestion({
      connectionId: CONN_A,
      chatId: CHAT_1,
      question: 'Why did orders fail?',
    })

    expect(sent).toBe(true)
    expect(ipc.payloads('assistant_send_turn')).toEqual([
      {
        session: SESSION_A,
        chat: CHAT_1,
        question: 'Why did orders fail?',
        attachment: {
          tabId: ATTACHED_SELECTION_FIXTURE.tabId,
          sql: ATTACHED_SELECTION_FIXTURE.sql,
        },
        skill: null,
      },
    ])
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toBeUndefined()
    expect(useAssistantStore.getState().chatAttachments[CHAT_1]).toEqual(ATTACHED_SELECTION_FIXTURE)

    await stopChatTurn(CONN_A, CHAT_1)
    expect(ipc.payloads('assistant_stop_turn')).toEqual([{ session: SESSION_A, chat: CHAT_1 }])

    attachSelection({ connectionId: CONN_A, selection: UPDATED_SELECTION_FIXTURE })
    ipc.override('assistant_send_turn', () => {
      throw new Error('Model unavailable')
    })
    const failed = await askQuestion({ connectionId: CONN_A, chatId: CHAT_1, question: 'Retry' })
    expect(failed).toBe(false)
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Model unavailable')
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toEqual(
      UPDATED_SELECTION_FIXTURE
    )

    ipc.override('assistant_send_turn', () => {
      attachSelection({ connectionId: CONN_A, selection: ATTACHED_SELECTION_FIXTURE })
      return { turn: TURN_1, snapshot: SESSION_A_SNAPSHOT }
    })
    await askQuestion({ connectionId: CONN_A, chatId: CHAT_1, question: 'Retry' })
    expect(useAssistantStore.getState().chatAttachments[CHAT_1]).toEqual(UPDATED_SELECTION_FIXTURE)
    expect(useAssistantStore.getState().pendingAttachments[CONN_A]).toEqual(
      ATTACHED_SELECTION_FIXTURE
    )

    dismissConnectionError(CONN_A)
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBeUndefined()
  })

  it('removes chat state and evidence on deletion and forgets all state on disconnect', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    applySnapshot({ connectionId: CONN_B, snapshot: SESSION_B_SNAPSHOT })
    useAssistantStore.setState({
      evidence: { [evidenceKey(CHAT_1, 'call-1')]: RECORDED_RESULT_FIXTURE },
      chatAttachments: { [CHAT_1]: ATTACHED_SELECTION_FIXTURE },
    })
    ipc.override('assistant_delete_chat', () => ({
      ...SESSION_A_SNAPSHOT,
      chats: [SESSION_A_SNAPSHOT.chats[1]],
      pendingApprovals: [],
      operations: [],
    }))

    await removeChat(CONN_A, CHAT_1)

    expect(useAssistantStore.getState().evidence).toEqual({})
    expect(useAssistantStore.getState().chatAttachments).toEqual({})
    expect(useAssistantStore.getState().approvals[APPROVAL_1]).toBeUndefined()
    expect(useAssistantStore.getState().approvals[APPROVAL_2]).toBeDefined()

    forgetConnection(CONN_A)
    const afterForget = useAssistantStore.getState()
    expect(afterForget.connections[CONN_A]).toBeUndefined()
    expect(afterForget.connections[CONN_B]).toBeDefined()
    expect(afterForget.operations[OP_1]).toBeUndefined()
    expect(afterForget.operations[OP_2]).toBeDefined()
  })

  it('handles missing connections and IPC errors gracefully', async () => {
    await newChat('missing')
    await removeChat('missing', CHAT_1)
    await stopChatTurn('missing', CHAT_1)
    expect(await askQuestion({ connectionId: 'missing', chatId: CHAT_1, question: 'Hi' })).toBe(
      false
    )

    ipc.override('assistant_session_snapshot', () => {
      throw new Error('Snapshot failed')
    })
    expect(await refreshConnection(CONN_A)).toBeNull()
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Snapshot failed')

    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    ipc.override('assistant_create_chat', () => {
      throw new Error('Create failed')
    })
    await newChat(CONN_A)
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Create failed')

    ipc.override('assistant_delete_chat', () => {
      throw new Error('Delete failed')
    })
    await removeChat(CONN_A, CHAT_1)
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Delete failed')

    ipc.override('assistant_stop_turn', () => {
      throw new Error('Stop failed')
    })
    await stopChatTurn(CONN_A, CHAT_1)
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Stop failed')
  })
})
