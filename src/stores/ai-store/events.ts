import {
  listenToAssistantEvents,
  type AssistantEvent,
  type AssistantEventPayload,
  type CompactionRecord,
  type ToolCallFinished,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { withoutKey } from '../../lib/record-utils'
import { withChatAccess } from './access'
import { DeltaBatchQueue, isDeltaEvent, type DeltaEvent } from './delta-batch'
import { withChatReasoning } from './reasoning'
import {
  connectionForSession,
  evidenceKey,
  forgetConnection,
  refreshAllConnections,
  refreshConnection,
  useAssistantStore,
  withStateSince,
  type AssistantStoreState,
  type LiveEntry,
  type LiveTurn,
} from './sessions'
import { withChatPatch } from './chat-patch'

type PayloadOf<TKind extends AssistantEventPayload['kind']> = Extract<
  AssistantEventPayload,
  { kind: TKind }
>

interface EventContext<TPayload> {
  state: AssistantStoreState
  event: AssistantEvent
  payload: TPayload
}

type StateChange = Partial<AssistantStoreState>

type EventHandlers = {
  [TKind in AssistantEventPayload['kind']]?: (
    context: EventContext<PayloadOf<TKind>>
  ) => StateChange
}

const REFRESHING_KINDS = new Set<AssistantEventPayload['kind']>([
  'sessionOpened',
  'chatCreated',
  'chatDeleted',
  'turnFinished',
])

function emptyLiveTurn(turnId: string, question: string): LiveTurn {
  return { turnId: turnId, question: question, phase: null, entries: [] }
}

function startedLiveTurn(turnId: string, payload: PayloadOf<'turnStarted'>): LiveTurn {
  const started = emptyLiveTurn(turnId, payload.question)
  if (!payload.skill) return started
  return { ...started, skill: payload.skill }
}

function liveTurnChange(
  context: EventContext<unknown>,
  update: (live: LiveTurn) => LiveTurn
): StateChange {
  const { state, event } = context
  const chatId = event.chat
  if (!chatId) return {}
  const current = state.liveTurns[chatId] ?? emptyLiveTurn(event.turn ?? '', '')
  return { liveTurns: { ...state.liveTurns, [chatId]: update(current) } }
}

type StreamedKind = 'text' | 'thinking'

interface StreamedDelta {
  kind: StreamedKind
  round: number
  text: string
}

function isSameStream(
  entry: LiveEntry | undefined,
  delta: StreamedDelta
): entry is Extract<LiveEntry, { kind: StreamedKind }> {
  if (!entry) return false
  if (entry.kind !== delta.kind) return false
  return entry.round === delta.round
}

function appendDelta(live: LiveTurn, delta: StreamedDelta): LiveTurn {
  const last = live.entries[live.entries.length - 1]
  if (!isSameStream(last, delta)) return withEntry(live, delta)
  const merged = { ...delta, text: `${last.text}${delta.text}` }
  return { ...live, phase: null, entries: [...live.entries.slice(0, -1), merged] }
}

function withEntry(live: LiveTurn, entry: LiveEntry): LiveTurn {
  return { ...live, phase: null, entries: [...live.entries, entry] }
}

function finishToolEntry(entry: LiveEntry, finished: ToolCallFinished): LiveEntry {
  const isFinishedCall = entry.kind === 'tool' && entry.call.callId === finished.callId
  if (!isFinishedCall) return entry
  return {
    kind: 'tool',
    call: {
      ...entry.call,
      state: finished.status,
      message: finished.message,
      result: finished.result,
    },
  }
}

function denyTool(live: LiveTurn, denied: PayloadOf<'toolCallDenied'>): LiveTurn {
  const started = live.entries.some(
    (entry) => entry.kind === 'tool' && entry.call.callId === denied.callId
  )
  if (started) {
    const finished: ToolCallFinished = {
      callId: denied.callId,
      round: denied.round,
      status: 'denied',
      message: denied.reason,
      result: null,
    }
    return { ...live, entries: live.entries.map((entry) => finishToolEntry(entry, finished)) }
  }
  return withEntry(live, {
    kind: 'tool',
    call: {
      callId: denied.callId,
      tool: denied.tool,
      input: null,
      label: null,
      target: null,
      state: 'denied',
      message: denied.reason,
      result: null,
    },
  })
}

function compactionRecordOf(payload: PayloadOf<'compactionFinished'>): CompactionRecord {
  return {
    mode: payload.mode,
    reason: payload.reason,
    messagesBefore: payload.messagesBefore,
    messagesAfter: payload.messagesAfter,
  }
}

function isFailedCompaction(payload: PayloadOf<'compactionFinished'>): boolean {
  return payload.mode === 'failed'
}

function compactionFinishedChange(
  context: EventContext<PayloadOf<'compactionFinished'>>
): StateChange {
  if (isFailedCompaction(context.payload)) return {}
  const record = compactionRecordOf(context.payload)
  return liveTurnChange(context, (live) => withEntry(live, { kind: 'compaction', record: record }))
}

function contextChange(context: EventContext<PayloadOf<'contextChanged'>>): StateChange {
  const chatId = context.event.chat
  if (!chatId) return {}
  return withChatPatch(context.state, {
    chatId: chatId,
    patch: { context: context.payload.context },
  })
}

function closedSessionChange(context: EventContext<unknown>): StateChange {
  const connectionId = connectionForSession(context.event.session)
  if (connectionId) forgetConnection(connectionId)
  return {}
}

const EVENT_HANDLERS: EventHandlers = {
  sessionClosed: closedSessionChange,
  accessChanged: (context) =>
    context.event.chat
      ? withChatAccess(context.state, {
          chatId: context.event.chat,
          access: context.payload.access,
        })
      : {},
  reasoningChanged: (context) =>
    context.event.chat
      ? withChatReasoning(context.state, {
          chatId: context.event.chat,
          reasoning: context.payload.reasoning,
        })
      : {},
  turnStarted: (context) =>
    liveTurnChange(context, () => startedLiveTurn(context.event.turn ?? '', context.payload)),
  memoriesRecalled: (context) =>
    liveTurnChange(context, (live) => ({
      ...live,
      recalledMemories: context.payload.memories,
    })),
  modelWaiting: (context) =>
    liveTurnChange(context, (live) => ({ ...live, phase: context.payload.phase })),
  textDelta: (context) =>
    liveTurnChange(context, (live) =>
      appendDelta(live, { kind: 'text', round: context.payload.round, text: context.payload.text })
    ),
  thinkingDelta: (context) =>
    liveTurnChange(context, (live) =>
      appendDelta(live, {
        kind: 'thinking',
        round: context.payload.round,
        text: context.payload.text,
      })
    ),
  toolCallStarted: (context) =>
    liveTurnChange(context, (live) =>
      withEntry(live, {
        kind: 'tool',
        call: {
          callId: context.payload.callId,
          tool: context.payload.tool,
          input: context.payload.input,
          label: context.payload.label,
          target: context.payload.target,
          state: 'running',
          message: null,
          result: null,
        },
      })
    ),
  toolCallDenied: (context) => liveTurnChange(context, (live) => denyTool(live, context.payload)),
  toolCallFinished: (context) => {
    const change = liveTurnChange(context, (live) => ({
      ...live,
      entries: live.entries.map((entry) => finishToolEntry(entry, context.payload)),
    }))
    const { result, callId } = context.payload
    const chatId = context.event.chat
    if (!result) return change
    if (!chatId) return change
    return {
      ...change,
      evidence: { ...context.state.evidence, [evidenceKey(chatId, callId)]: result },
    }
  },
  hookNotice: (context) =>
    liveTurnChange(context, (live) =>
      withEntry(live, { kind: 'notice', text: context.payload.text })
    ),
  compactionStarted: (context) =>
    liveTurnChange(context, (live) => ({ ...live, phase: 'summarising' })),
  compactionFinished: compactionFinishedChange,
  contextChanged: contextChange,
  approvalRequested: ({ state, payload }) => ({
    approvals: { ...state.approvals, [payload.approval.approvalId]: payload.approval },
  }),
  approvalResolved: ({ state, payload }) => ({
    approvals: withoutKey(state.approvals, payload.approvalId),
  }),
  operationUpdated: ({ state, payload }) => {
    const operations = { ...state.operations, [payload.operation.operationId]: payload.operation }
    return {
      operations: operations,
      operationsSince: withStateSince(state.operationsSince, operations),
    }
  },
  operationFinished: ({ state, payload }) => {
    const known = state.operations[payload.operationId]
    const finished = known
      ? {
          ...state.finishedOperations,
          [payload.operationId]: { operation: known, terminal: payload.terminal },
        }
      : state.finishedOperations
    return {
      operations: withoutKey(state.operations, payload.operationId),
      operationsSince: withoutKey(state.operationsSince, payload.operationId),
      finishedOperations: finished,
    }
  },
  turnFinished: (context) => {
    const { state, event, payload } = context
    if (!event.chat) return {}
    const live = state.liveTurns[event.chat]
    const matchingTurn = live?.turnId === event.turn && payload.readSummary !== undefined
    const change = matchingTurn
      ? liveTurnChange(context, (turn) => ({ ...turn, readSummary: payload.readSummary }))
      : {}
    if (payload.outcome === 'answered') return change
    return {
      ...change,
      outcomes: {
        ...state.outcomes,
        [event.chat]: {
          outcome: payload.outcome,
          error: payload.error,
          question: state.liveTurns[event.chat]?.question ?? null,
        },
      },
    }
  },
}

function isAlreadyApplied(
  state: AssistantStoreState,
  event: AssistantEvent,
  connectionId: string | null
): boolean {
  if (!connectionId) return false
  const connection = state.connections[connectionId]
  if (!connection) return false
  return event.sequence <= connection.appliedThrough
}

function isSequenceGap(lastSequence: number, sequence: number): boolean {
  const hasHistory = lastSequence > 0
  return hasHistory && sequence > lastSequence + 1
}

function computeEventChange(state: AssistantStoreState, event: AssistantEvent): StateChange {
  const connectionId = connectionForSession(event.session)
  if (isAlreadyApplied(state, event, connectionId)) return {}
  const handler = EVENT_HANDLERS[event.payload.kind] as
    ((context: EventContext<AssistantEventPayload>) => StateChange) | undefined
  if (!handler) return {}
  return handler({
    state: state,
    event: event,
    payload: event.payload,
  })
}

export function applyAssistantEvent(event: AssistantEvent): void {
  const change = computeEventChange(useAssistantStore.getState(), event)
  const hasChange = Object.keys(change).length > 0
  if (hasChange) useAssistantStore.setState(change)
}

function refreshAfter(event: AssistantEvent): void {
  if (!REFRESHING_KINDS.has(event.payload.kind)) return
  const connectionId = connectionForSession(event.session)
  if (!connectionId) return
  void refreshConnection(connectionId)
}

const deltaQueue = new DeltaBatchQueue()

function applyDeltaBatch(
  state: AssistantStoreState,
  deltas: DeltaEvent[],
  maxSequence: number
): StateChange {
  let workingState = state
  let changedLiveTurns = false
  for (const event of deltas) {
    const change = computeEventChange(workingState, event)
    if (change.liveTurns) {
      workingState = { ...workingState, liveTurns: change.liveTurns }
      changedLiveTurns = true
    }
  }
  const lastSequence = Math.max(state.lastSequence, maxSequence)
  if (!changedLiveTurns) return { lastSequence }
  return { liveTurns: workingState.liveTurns, lastSequence: lastSequence }
}

export function flushPendingDeltas(): void {
  const batch = deltaQueue.take()
  if (!batch) return
  useAssistantStore.setState((state) => applyDeltaBatch(state, batch.deltas, batch.maxSequence))
}

function enqueueDeltaEvent(event: DeltaEvent): void {
  const state = useAssistantStore.getState()
  const effectiveSequence = deltaQueue.effectiveSequence(state.lastSequence)
  const missedEvents = isSequenceGap(effectiveSequence, event.sequence)
  deltaQueue.recordSequence(event.sequence)
  const connectionId = connectionForSession(event.session)
  const shouldQueue = !isAlreadyApplied(state, event, connectionId)
  if (shouldQueue) deltaQueue.push(event)
  deltaQueue.schedule(flushPendingDeltas)
  if (missedEvents) void refreshAllConnections()
}

export function receiveAssistantEvent(event: AssistantEvent): void {
  if (isDeltaEvent(event)) {
    enqueueDeltaEvent(event)
    return
  }
  flushPendingDeltas()
  const state = useAssistantStore.getState()
  const missedEvents = isSequenceGap(state.lastSequence, event.sequence)
  const nextSequence = Math.max(state.lastSequence, event.sequence)
  const change = computeEventChange(state, event)
  const sequenceChanged = nextSequence !== state.lastSequence
  const hasChange = sequenceChanged || Object.keys(change).length > 0
  if (hasChange) {
    useAssistantStore.setState(sequenceChanged ? { ...change, lastSequence: nextSequence } : change)
  }
  refreshAfter(event)
  if (missedEvents) void refreshAllConnections()
}

let stopListening: (() => void) | null = null

export async function startAssistantEvents(): Promise<void> {
  if (stopListening) return
  try {
    stopListening = await listenToAssistantEvents(receiveAssistantEvent)
  } catch (error) {
    logFrontend(
      'error',
      `[assistant] Listening for assistant events failed: ${toErrorMessage(error)}`
    )
  }
}

export function stopAssistantEvents(): void {
  deltaQueue.clear()
  stopListening?.()
  stopListening = null
}
