import type {
  AssistantEvent,
  AssistantEventPayload,
  ChatSnapshot,
  SessionSnapshot,
} from '../../lib/ai-commands'
import { withoutKey } from '../../lib/record-utils'
import { withChatPatch } from './chat-patch'
import { withStateSince } from './operation-state'
import type { AssistantStoreState } from './sessions'

export type EventKind = AssistantEventPayload['kind']

export type PayloadOf<TKind extends EventKind> = Extract<AssistantEventPayload, { kind: TKind }>

export interface EventContext<TPayload> {
  state: AssistantStoreState
  event: AssistantEvent
  payload: TPayload
}

export type StateChange = Partial<AssistantStoreState>

export type EventHandlers = {
  [TKind in EventKind]?: (context: EventContext<PayloadOf<TKind>>) => StateChange
}

function chatChange(context: EventContext<unknown>, patch: Partial<ChatSnapshot>): StateChange {
  const chatId = context.event.chat
  if (!chatId) return {}
  return withChatPatch(context.state, { chatId, patch })
}

function operationFinishedChange({
  state,
  payload,
}: EventContext<PayloadOf<'operationFinished'>>): StateChange {
  const { operationId, terminal, metrics } = payload
  const operation = state.operations[operationId]
  const remaining = {
    operations: withoutKey(state.operations, operationId),
    operationsSince: withoutKey(state.operationsSince, operationId),
  }
  if (!operation) return remaining
  return {
    ...remaining,
    finishedOperations: {
      ...state.finishedOperations,
      [operationId]: { operation, terminal, metrics },
    },
  }
}

export const SNAPSHOT_EVENT_HANDLERS: EventHandlers = {
  accessChanged: (context) => chatChange(context, { access: context.payload.access }),
  reasoningChanged: (context) => chatChange(context, { reasoning: context.payload.reasoning }),
  contextChanged: (context) => chatChange(context, { context: context.payload.context }),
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
  operationFinished: operationFinishedChange,
}

export interface EventApplication {
  handlers: EventHandlers
  event: AssistantEvent
}

export function eventChange(
  state: AssistantStoreState,
  { handlers, event }: EventApplication
): StateChange {
  const handler = handlers[event.payload.kind] as
    ((context: EventContext<AssistantEventPayload>) => StateChange) | undefined
  if (!handler) return {}
  return handler({ state: state, event: event, payload: event.payload })
}

const RECENT_EVENT_LIMIT = 200

export function recentEventsChange(state: AssistantStoreState, event: AssistantEvent): StateChange {
  const isReplayable = event.payload.kind in SNAPSHOT_EVENT_HANDLERS
  if (!isReplayable) return {}
  return { recentEvents: [...state.recentEvents, event].slice(-RECENT_EVENT_LIMIT) }
}

export function replayEvents(
  state: AssistantStoreState,
  events: AssistantEvent[]
): AssistantStoreState {
  return events.reduce(
    (replayed, event) => ({
      ...replayed,
      ...eventChange(replayed, { handlers: SNAPSHOT_EVENT_HANDLERS, event: event }),
    }),
    state
  )
}

const KINDS_COMMITTED_WHEN_THE_TURN_ENDS = new Set<EventKind>([
  'turnStarted',
  'memoriesRecalled',
  'modelWaiting',
  'thinkingDelta',
  'textDelta',
  'toolCallStarted',
  'toolCallDenied',
  'toolCallFinished',
  'hookNotice',
  'compactionStarted',
  'compactionFinished',
  'contextChanged',
])

const KINDS_MISSING_FROM_SNAPSHOTS = new Set<EventKind>(['turnFinished'])

function isTurnRunning(snapshot: SessionSnapshot, { chat, turn }: AssistantEvent): boolean {
  if (!turn) return false
  return snapshot.chats.some(
    (candidate) => candidate.chat === chat && candidate.activeTurn === turn
  )
}

export function isHeldBySnapshot(snapshot: SessionSnapshot, event: AssistantEvent): boolean {
  const { kind } = event.payload
  if (event.sequence > snapshot.lastSequence) return false
  if (KINDS_MISSING_FROM_SNAPSHOTS.has(kind)) return false
  if (KINDS_COMMITTED_WHEN_THE_TURN_ENDS.has(kind)) return !isTurnRunning(snapshot, event)
  return true
}
