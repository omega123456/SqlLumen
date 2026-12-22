import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ipc } from '../../ipc-mock'
import { makeOperationMetrics } from '../../helpers/ai-test-utils'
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
  APPROVAL_2,
  CALL_1,
  CHAT_1,
  CHAT_1_SNAPSHOT,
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
  TURN_1,
  assistantEvent,
} from './store.fixtures'
import {
  LIMITED_OUTCOME,
  LIVE_STREAM_ENTRIES,
  LIVE_STREAM_EVENTS,
  NEXT_APPROVAL,
  STATE_CHANGES_DURING_SNAPSHOT,
  STOPPING_OPERATION,
  TURN_LIMIT_REACHED,
} from './events.fixtures'

beforeEach(() => {
  resetAssistantStore()
  applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
})

afterEach(() => {
  stopAssistantEvents()
})

const STOPPED_METRICS = makeOperationMetrics({ rows: null })

describe('ai-store/events', () => {
  it('merges streamed thinking, text, tools, notices, approvals, operations and outcomes', () => {
    LIVE_STREAM_EVENTS.forEach(applyAssistantEvent)

    const state = useAssistantStore.getState()
    const live = state.liveTurns[CHAT_1]
    expect(live.phase).toBeNull()
    expect(live.entries).toEqual(LIVE_STREAM_ENTRIES)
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

    applyAssistantEvent(TURN_LIMIT_REACHED)
    expect(useAssistantStore.getState().outcomes[CHAT_1]).toEqual({
      ...LIMITED_OUTCOME,
      question: 'Why?',
      skill: SKILL_INVOCATION_FIXTURE.name,
    })
  })

  it('keeps state changes that a snapshot taken before them does not hold', () => {
    STATE_CHANGES_DURING_SNAPSHOT.forEach(receiveAssistantEvent)

    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })

    const state = useAssistantStore.getState()
    expect(state.approvals).toEqual({ [APPROVAL_2]: NEXT_APPROVAL })
    expect(state.operations).toEqual({ [OP_1]: STOPPING_OPERATION })
    expect(state.connections[CONN_A].snapshot.chats[0]).toEqual({
      ...CHAT_1_SNAPSHOT,
      access: SELECT_ON_ACCESS,
      reasoning: 'high',
      context: REPORTED_CONTEXT,
    })
  })

  it('keeps streamed text once while snapshots and events overtake each other', () => {
    const lateTextSequence = SEQUENCE_SIX + 1
    const finishedSequence = lateTextSequence + 1
    const answeringSnapshot = {
      ...SESSION_A_SNAPSHOT,
      lastSequence: lateTextSequence,
      chats: [{ ...CHAT_1_SNAPSHOT, activeTurn: TURN_1 }],
    }
    const finishedSnapshot = { ...SESSION_A_SNAPSHOT, lastSequence: finishedSequence }
    receiveAssistantEvent(assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Why?' }))
    receiveAssistantEvent(
      assistantEvent(SEQUENCE_SIX, { kind: 'textDelta', round: 1, text: 'Hi ' })
    )
    flushPendingDeltas()

    applySnapshot({ connectionId: CONN_A, snapshot: SESSION_A_SNAPSHOT })
    applySnapshot({ connectionId: CONN_A, snapshot: answeringSnapshot })
    receiveAssistantEvent(
      assistantEvent(lateTextSequence, { kind: 'textDelta', round: 1, text: 'there' })
    )
    flushPendingDeltas()
    expect(useAssistantStore.getState().liveTurns[CHAT_1].entries).toEqual([
      { kind: 'text', round: 1, text: 'Hi there' },
    ])

    applySnapshot({ connectionId: CONN_A, snapshot: finishedSnapshot })
    applySnapshot({ connectionId: CONN_A, snapshot: answeringSnapshot })
    applyAssistantEvent(
      assistantEvent(lateTextSequence, { kind: 'hookNotice', round: 1, text: 'Late' })
    )
    applyAssistantEvent({ ...TURN_LIMIT_REACHED, sequence: finishedSequence })
    const settled = useAssistantStore.getState()
    expect(settled.connections[CONN_A].snapshot).toEqual(finishedSnapshot)
    expect(settled.liveTurns).toEqual({})
    expect(settled.outcomes[CHAT_1]).toEqual(LIMITED_OUTCOME)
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
        metrics: STOPPED_METRICS,
      })
    )
    expect(useAssistantStore.getState().operations[OP_1]).toBeUndefined()
    expect(useAssistantStore.getState().finishedOperations[OP_1]).toEqual({
      operation: { ...OPERATION_1_SNAPSHOT, state: { state: 'stopping' } },
      terminal: { terminal: 'stopped' },
      metrics: STOPPED_METRICS,
    })

    applyAssistantEvent(TURN_LIMIT_REACHED)
    expect(useAssistantStore.getState().outcomes[CHAT_1]).toEqual(LIMITED_OUTCOME)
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
      { kind: 'notice', round: 1, text: 'Done' },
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
