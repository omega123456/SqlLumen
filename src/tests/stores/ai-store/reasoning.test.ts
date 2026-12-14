import { beforeEach, describe, expect, it } from 'vitest'
import { ipc } from '../../ipc-mock'
import {
  DEFAULT_REASONING_LEVEL,
  REASONING_LEVEL_OPTIONS,
  changeChatReasoning,
  reasoningChoices,
  reasoningLevelLabel,
  resolveReasoningLevel,
  withChatReasoning,
} from '../../../stores/ai-store/reasoning'
import { applyAssistantEvent } from '../../../stores/ai-store/events'
import {
  applySnapshot,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import { CHAT_1, CONN_A, SEQUENCE_TEN, SESSION_A_SNAPSHOT, assistantEvent } from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
})

describe('ai-store/reasoning', () => {
  it('formats reasoning labels, resolves stored values, and builds chat choices', () => {
    expect(DEFAULT_REASONING_LEVEL).toBe('medium')
    expect(reasoningLevelLabel('none')).toBe('None')
    expect(reasoningLevelLabel('xhigh')).toBe('Extra high')
    expect(resolveReasoningLevel('high')).toBe('high')
    expect(resolveReasoningLevel('  xhigh ')).toBe('xhigh')
    expect(resolveReasoningLevel('unknown')).toBe('medium')
    expect(reasoningChoices('medium')).toEqual([
      {
        value: 'inherit',
        label: 'Default (Medium)',
        description: 'Follows the level set in AI settings.',
      },
      ...REASONING_LEVEL_OPTIONS,
    ])
  })

  it('updates one chat reasoning override via IPC and events, and refreshes on failure', async () => {
    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    ipc.override('assistant_set_chat_reasoning', () => 'high')

    await changeChatReasoning({
      connectionId: CONN_A,
      chatId: CHAT_1,
      reasoning: 'high',
    })

    expect(useAssistantStore.getState().connections[CONN_A].snapshot.chats[0].reasoning).toBe(
      'high'
    )

    const patched = withChatReasoning(useAssistantStore.getState(), {
      chatId: CHAT_1,
      reasoning: null,
    })
    expect(patched.connections[CONN_A].snapshot.chats[0].reasoning).toBeNull()

    applyAssistantEvent(
      assistantEvent(SEQUENCE_TEN, { kind: 'reasoningChanged', reasoning: 'xhigh' })
    )
    expect(useAssistantStore.getState().connections[CONN_A].snapshot.chats[0].reasoning).toBe(
      'xhigh'
    )

    ipc.override('assistant_set_chat_reasoning', () => {
      throw new Error('Reasoning update failed')
    })
    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)
    await changeChatReasoning({
      connectionId: CONN_A,
      chatId: CHAT_1,
      reasoning: 'low',
    })
    expect(useAssistantStore.getState().connectionErrors[CONN_A]).toBe('Reasoning update failed')

    await changeChatReasoning({
      connectionId: 'missing',
      chatId: CHAT_1,
      reasoning: 'low',
    })
  })
})
