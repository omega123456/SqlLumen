import {
  listenToAssistantEvents,
  type AssistantEvent,
  type CompactionRecord,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { DeltaBatchQueue, isDeltaEvent, type DeltaEvent } from './delta-batch'
import {
  connectionForSession,
  evidenceKey,
  forgetConnection,
  refreshAllConnections,
  refreshConnection,
  useAssistantStore,
  type AssistantStoreState,
  type LiveEntry,
  type LiveTurn,
} from './sessions'
import { denyTool, finishToolEntry, withEntry } from './live-turn'
import {
  SNAPSHOT_EVENT_HANDLERS,
  eventChange,
  isHeldBySnapshot,
  recentEventsChange,
  type EventContext,
  type EventHandlers,
  type EventKind,
  type PayloadOf,
  type StateChange,
} from './snapshot-events'

const REFRESHING_KINDS = new Set<EventKind>([
  'sessionOpened',
  'chatCreated',
  'chatDeleted',
  'turnFinished',
])

function emptyLiveTurn({ turn, sequence }: AssistantEvent): LiveTurn {
  return {
    turnId: turn ?? '',
    startedSequence: sequence,
    question: '',
    phase: null,
    entries: [],
  }
}

function startedLiveTurn({ event, payload }: EventContext<PayloadOf<'turnStarted'>>): LiveTurn {
  const started = { ...emptyLiveTurn(event), question: payload.question }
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
  const current = state.liveTurns[chatId] ?? emptyLiveTurn(event)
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

function closedSessionChange(context: EventContext<unknown>): StateChange {
  const connectionId = connectionForSession(context.event.session)
  if (connectionId) forgetConnection(connectionId)
  return {}
}

const EVENT_HANDLERS: EventHandlers = {
  ...SNAPSHOT_EVENT_HANDLERS,
  sessionClosed: closedSessionChange,
  turnStarted: (context) => liveTurnChange(context, () => startedLiveTurn(context)),
  memoriesRecalled: (context) =>
    liveTurnChange(context, (live) => ({
      ...live,
      recalledMemories: context.payload.memories,
    })),
  modelWaiting: ({ state, event, payload }) =>
    liveTurnChange({ state, event, payload }, (live) => ({
      ...live,
      phase: payload.phase,
      modelRound: { round: payload.round, phase: payload.phase },
    })),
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
        round: context.payload.round,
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
      withEntry(live, {
        kind: 'notice',
        round: context.payload.round,
        text: context.payload.text,
      })
    ),
  compactionStarted: (context) =>
    liveTurnChange(context, (live) => ({ ...live, phase: 'summarising' })),
  compactionFinished: compactionFinishedChange,
  turnFinished: (context) => {
    const { state, event, payload } = context
    if (!event.chat) return {}
    const live = state.liveTurns[event.chat]
    const change =
      live?.turnId === event.turn
        ? liveTurnChange(context, (turn) => ({
            ...turn,
            finished: true,
            readSummary: payload.readSummary,
          }))
        : {}
    if (payload.outcome === 'answered') return change
    return {
      ...change,
      outcomes: {
        ...state.outcomes,
        [event.chat]: {
          outcome: payload.outcome,
          roundLimit: payload.roundLimit,
          error: payload.error,
          question: live?.question ?? null,
          skill: live?.skill?.name ?? null,
        },
      },
    }
  },
}

function isAlreadyApplied(state: AssistantStoreState, event: AssistantEvent): boolean {
  const connectionId = connectionForSession(event.session)
  if (!connectionId) return false
  const connection = state.connections[connectionId]
  if (!connection) return false
  return isHeldBySnapshot(connection.snapshot, event)
}

function isSequenceGap(lastSequence: number, sequence: number): boolean {
  const hasHistory = lastSequence > 0
  return hasHistory && sequence > lastSequence + 1
}

function computeEventChange(state: AssistantStoreState, event: AssistantEvent): StateChange {
  const recorded = recentEventsChange(state, event)
  if (isAlreadyApplied(state, event)) return recorded
  return { ...recorded, ...eventChange(state, { handlers: EVENT_HANDLERS, event: event }) }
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
  const shouldQueue = !isAlreadyApplied(state, event)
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
