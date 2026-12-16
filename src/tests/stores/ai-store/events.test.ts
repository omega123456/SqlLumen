import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { ASSISTANT_EVENT_NAME } from '../../../lib/ai-commands'
import {
  applyAssistantEvent,
  flushPendingDeltas,
  receiveAssistantEvent,
  startAssistantEvents,
  stopAssistantEvents,
} from '../../../stores/ai-store/events'
import {
  applySnapshot,
  evidenceKey,
  resetAssistantStore,
  useAssistantStore,
} from '../../../stores/ai-store/sessions'
import {
  APPROVAL_1,
  APPROVAL_1_SNAPSHOT,
  CALL_1,
  CHAT_1,
  CONN_A,
  OP_1,
  OPERATION_1_SNAPSHOT,
  RECORDED_RESULT_FIXTURE,
  REPORTED_CONTEXT,
  SELECT_ON_ACCESS,
  SEQUENCE_FIVE,
  SEQUENCE_SIX,
  SEQUENCE_TEN,
  SESSION_A_SNAPSHOT,
  SUMMARISED_RECORD,
  SKILL_INVOCATION_FIXTURE,
  assistantEvent,
} from './store.fixtures'

beforeEach(() => {
  resetAssistantStore()
  applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
})

afterEach(() => {
  stopAssistantEvents()
})

function emitLiveStreamSequence(): void {
  applyAssistantEvent(assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Why?' }))
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, { kind: 'modelWaiting', round: 1, phase: 'investigating' })
  )
  applyAssistantEvent(assistantEvent(SEQUENCE_SIX, { kind: 'thinkingDelta', round: 1, text: 'A' }))
  applyAssistantEvent(assistantEvent(SEQUENCE_SIX, { kind: 'thinkingDelta', round: 1, text: 'B' }))
  applyAssistantEvent(assistantEvent(SEQUENCE_SIX, { kind: 'textDelta', round: 1, text: 'Hi ' }))
  applyAssistantEvent(assistantEvent(SEQUENCE_SIX, { kind: 'textDelta', round: 1, text: 'there' }))
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, {
      kind: 'toolCallStarted',
      callId: CALL_1,
      round: 1,
      tool: 'handbook_read_document',
      label: null,
      target: null,
      input: { document: 'delivery-codes' },
    })
  )
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, {
      kind: 'toolCallStarted',
      callId: 'call-denied',
      round: 1,
      tool: 'read_data',
      label: null,
      target: null,
      input: null,
    })
  )
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, {
      kind: 'toolCallDenied',
      callId: 'call-denied',
      round: 1,
      tool: 'read_data',
      reason: 'Writes are never allowed',
    })
  )
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, {
      kind: 'toolCallFinished',
      callId: CALL_1,
      round: 1,
      status: 'completed',
      message: null,
      result: RECORDED_RESULT_FIXTURE,
    })
  )
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, { kind: 'hookNotice', round: 1, text: 'Repeat skipped' })
  )
  applyAssistantEvent(
    assistantEvent(SEQUENCE_SIX, { kind: 'accessChanged', access: SELECT_ON_ACCESS })
  )
}

describe('ai-store/events', () => {
  it('merges streamed thinking, text, tools, notices, approvals, operations and outcomes', () => {
    emitLiveStreamSequence()

    const state = useAssistantStore.getState()
    const live = state.liveTurns[CHAT_1]
    expect(live.phase).toBeNull()
    expect(live.entries).toEqual([
      { kind: 'thinking', round: 1, text: 'AB' },
      { kind: 'text', round: 1, text: 'Hi there' },
      {
        kind: 'tool',
        call: {
          callId: CALL_1,
          tool: 'handbook_read_document',
          input: { document: 'delivery-codes' },
          label: null,
          target: null,
          state: 'completed',
          message: null,
          result: RECORDED_RESULT_FIXTURE,
        },
      },
      {
        kind: 'tool',
        call: {
          callId: 'call-denied',
          tool: 'read_data',
          input: null,
          label: null,
          target: null,
          state: 'denied',
          message: 'Writes are never allowed',
          result: null,
        },
      },
      { kind: 'notice', text: 'Repeat skipped' },
    ])
    expect(state.evidence[evidenceKey(CHAT_1, CALL_1)]).toEqual(RECORDED_RESULT_FIXTURE)
    expect(state.connections[CONN_A].snapshot.chats[0].access).toEqual(SELECT_ON_ACCESS)
  })

  it('shows summarising, records live summary markers and patches the chat context', () => {
    applyAssistantEvent(
      assistantEvent(SEQUENCE_FIVE, {
        kind: 'turnStarted',
        question: 'Why?',
        skill: SKILL_INVOCATION_FIXTURE,
      })
    )
    expect(useAssistantStore.getState().liveTurns[CHAT_1].skill).toEqual(SKILL_INVOCATION_FIXTURE)
    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, { kind: 'compactionStarted', reason: 'providerOverflow' })
    )
    expect(useAssistantStore.getState().liveTurns[CHAT_1].phase).toBe('summarising')

    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, { kind: 'compactionFinished', ...SUMMARISED_RECORD })
    )
    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'compactionFinished',
        ...SUMMARISED_RECORD,
        mode: 'failed',
      })
    )
    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, { kind: 'contextChanged', context: REPORTED_CONTEXT })
    )

    const state = useAssistantStore.getState()
    expect(state.liveTurns[CHAT_1].phase).toBeNull()
    expect(state.liveTurns[CHAT_1].entries).toEqual([
      { kind: 'compaction', record: SUMMARISED_RECORD },
    ])
    expect(state.connections[CONN_A].snapshot.chats[0].context).toEqual(REPORTED_CONTEXT)
  })

  it('tracks approvals, operation updates, finished operations and turn outcomes', () => {
    applyAssistantEvent(
      assistantEvent(SEQUENCE_FIVE, { kind: 'approvalRequested', approval: APPROVAL_1_SNAPSHOT })
    )
    expect(useAssistantStore.getState().approvals[APPROVAL_1]).toEqual(APPROVAL_1_SNAPSHOT)

    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'approvalResolved',
        approvalId: APPROVAL_1,
        resolution: 'approved',
      })
    )
    expect(useAssistantStore.getState().approvals[APPROVAL_1]).toBeUndefined()

    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'operationUpdated',
        operation: { ...OPERATION_1_SNAPSHOT, state: { state: 'stopping' } },
      })
    )
    expect(useAssistantStore.getState().operations[OP_1].state).toEqual({ state: 'stopping' })

    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'operationFinished',
        operationId: OP_1,
        identity: OPERATION_1_SNAPSHOT.identity,
        terminal: { terminal: 'stopped' },
      })
    )
    expect(useAssistantStore.getState().operations[OP_1]).toBeUndefined()
    expect(useAssistantStore.getState().finishedOperations[OP_1].terminal).toEqual({
      terminal: 'stopped',
    })

    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'turnFinished',
        outcome: 'setupRequired',
        finalRound: 0,
        error: 'Model lacks tool calling',
      })
    )
    expect(useAssistantStore.getState().outcomes[CHAT_1]).toEqual({
      outcome: 'setupRequired',
      error: 'Model lacks tool calling',
      question: null,
    })
  })

  it('ignores stale sequences, resyncs on sequence gaps, and tears down on sessionClosed', async () => {
    ipc.override('assistant_session_snapshot', () => SESSION_A_SNAPSHOT)

    applyAssistantEvent(assistantEvent(1, { kind: 'textDelta', round: 1, text: 'stale' }))
    expect(useAssistantStore.getState().liveTurns[CHAT_1]).toBeUndefined()

    receiveAssistantEvent(assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Q1' }))
    receiveAssistantEvent(
      assistantEvent(SEQUENCE_TEN, { kind: 'textDelta', round: 1, text: 'Gap' })
    )
    await Promise.resolve()

    expect(ipc.calls('assistant_session_snapshot')).toEqual([{ connectionId: CONN_A }])

    applyAssistantEvent(assistantEvent(SEQUENCE_TEN, { kind: 'sessionClosed' }, { chat: null }))
    expect(useAssistantStore.getState().connections[CONN_A]).toBeUndefined()
  })

  it('subscribes to Tauri assistant-event notifications and cleans up on stop', async () => {
    await startAssistantEvents()
    await startAssistantEvents()

    await ipc.emit(
      ASSISTANT_EVENT_NAME,
      assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Via IPC' })
    )
    expect(useAssistantStore.getState().liveTurns[CHAT_1]?.question).toBe('Via IPC')

    const RECALLED_MEMORY_ID = 7
    const RECALLED_TIMESTAMP = 1_745_107_200
    applyAssistantEvent(assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Via IPC' }))
    applyAssistantEvent(
      assistantEvent(SEQUENCE_SIX, {
        kind: 'memoriesRecalled',
        memories: [
          {
            id: RECALLED_MEMORY_ID,
            scope: 'connection',
            memoryType: 'gotcha',
            summary: 'London TZ',
            content: 'events.created_at uses Europe/London',
            updatedAt: RECALLED_TIMESTAMP,
          },
        ],
      })
    )
    expect(useAssistantStore.getState().liveTurns[CHAT_1]?.recalledMemories).toEqual([
      expect.objectContaining({ id: RECALLED_MEMORY_ID, summary: 'London TZ' }),
    ])

    stopAssistantEvents()
  })

  it('batches streamed deltas into one frame update and flushes synchronously before non-delta events', () => {
    const seqStart = SEQUENCE_FIVE
    const seqDelta1 = SEQUENCE_SIX
    const seqDelta2 = SEQUENCE_SIX + 1
    const seqDelta3 = SEQUENCE_TEN - 1
    const seqNotice = SEQUENCE_TEN
    const setStateSpy = vi.spyOn(useAssistantStore, 'setState')

    receiveAssistantEvent(assistantEvent(seqStart, { kind: 'turnStarted', question: 'Q2' }))
    expect(setStateSpy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ lastSequence: seqStart })
    )
    setStateSpy.mockClear()

    receiveAssistantEvent(assistantEvent(seqDelta1, { kind: 'thinkingDelta', round: 1, text: 'A' }))
    receiveAssistantEvent(assistantEvent(seqDelta2, { kind: 'thinkingDelta', round: 1, text: 'B' }))
    receiveAssistantEvent(assistantEvent(seqDelta3, { kind: 'textDelta', round: 1, text: 'Hi' }))
    expect(setStateSpy).not.toHaveBeenCalled()

    receiveAssistantEvent(assistantEvent(seqNotice, { kind: 'hookNotice', round: 1, text: 'Done' }))
    const live = useAssistantStore.getState().liveTurns[CHAT_1]
    expect(live.entries).toEqual([
      { kind: 'thinking', round: 1, text: 'AB' },
      { kind: 'text', round: 1, text: 'Hi' },
      { kind: 'notice', text: 'Done' },
    ])
    expect(useAssistantStore.getState().lastSequence).toBe(seqNotice)

    setStateSpy.mockClear()
    receiveAssistantEvent(assistantEvent(seqNotice + 1, { kind: 'textDelta', round: 1, text: '!' }))
    flushPendingDeltas()
    expect(setStateSpy).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    expect(useAssistantStore.getState().liveTurns[CHAT_1].entries).toContainEqual({
      kind: 'text',
      round: 1,
      text: '!',
    })
    setStateSpy.mockRestore()
  })
})
