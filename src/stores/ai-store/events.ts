import {
  listenToAssistantEvents,
  type AssistantEvent,
  type AssistantEventPayload,
  type ToolCallFinished,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { withoutKey } from '../../lib/record-utils'
import { withChatAccess } from './access'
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
      target: null,
      state: 'denied',
      message: denied.reason,
      result: null,
    },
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
    liveTurnChange(context, () =>
      emptyLiveTurn(context.event.turn ?? '', context.payload.question)
    ),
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

function isAlreadyApplied(event: AssistantEvent, connectionId: string | null): boolean {
  if (!connectionId) return false
  const connection = useAssistantStore.getState().connections[connectionId]
  if (!connection) return false
  return event.sequence <= connection.appliedThrough
}

function isSequenceGap(lastSequence: number, sequence: number): boolean {
  const hasHistory = lastSequence > 0
  return hasHistory && sequence > lastSequence + 1
}

export function applyAssistantEvent(event: AssistantEvent): void {
  const connectionId = connectionForSession(event.session)
  if (isAlreadyApplied(event, connectionId)) return
  const handler = EVENT_HANDLERS[event.payload.kind] as
    ((context: EventContext<AssistantEventPayload>) => StateChange) | undefined
  if (!handler) return
  const change = handler({
    state: useAssistantStore.getState(),
    event: event,
    payload: event.payload,
  })
  useAssistantStore.setState(change)
}

function refreshAfter(event: AssistantEvent): void {
  if (!REFRESHING_KINDS.has(event.payload.kind)) return
  const connectionId = connectionForSession(event.session)
  if (!connectionId) return
  void refreshConnection(connectionId)
}

export function receiveAssistantEvent(event: AssistantEvent): void {
  const { lastSequence } = useAssistantStore.getState()
  const missedEvents = isSequenceGap(lastSequence, event.sequence)
  useAssistantStore.setState({ lastSequence: Math.max(lastSequence, event.sequence) })
  applyAssistantEvent(event)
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
  stopListening?.()
  stopListening = null
}
