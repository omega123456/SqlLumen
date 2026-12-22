import type {
  ActivitySnapshot,
  ApprovalSnapshot,
  ChatSnapshot,
  OperationSnapshot,
  SessionSnapshot,
} from '../../lib/ai-commands'
import { filterRecord } from '../../lib/record-utils'
import type { LiveTurn } from './live-turn'
import { withStateSince } from './operation-state'
import type { AssistantStoreState, ConnectionAssistant } from './sessions'
import { isHeldBySnapshot, replayEvents } from './snapshot-events'
import { retainStepGroupPreferences } from './step-group-preferences'

export const approvalSession = (approval: ApprovalSnapshot): string =>
  approval.request.identity.session

export const operationSession = (operation: OperationSnapshot): string => operation.identity.session

export const lastChatId = (chats: ChatSnapshot[]): string | null =>
  chats[chats.length - 1]?.chat ?? null

export function keepOtherSessions<TItem>(
  items: Record<string, TItem>,
  session: string,
  sessionOf: (item: TItem) => string
): Record<string, TItem> {
  return filterRecord(items, (_key, item) => sessionOf(item) !== session)
}

function approvalsById(approvals: ApprovalSnapshot[]): Record<string, ApprovalSnapshot> {
  return Object.fromEntries(approvals.map((approval) => [approval.approvalId, approval]))
}

function operationsById(operations: OperationSnapshot[]): Record<string, OperationSnapshot> {
  return Object.fromEntries(operations.map((operation) => [operation.operationId, operation]))
}

function isSettledIn(snapshot: SessionSnapshot, chat: ChatSnapshot, live: LiveTurn): boolean {
  if (live.turnId === chat.activeTurn) return false
  return live.startedSequence <= snapshot.lastSequence
}

function unsettledLiveTurns(
  liveTurns: Record<string, LiveTurn>,
  snapshot: SessionSnapshot
): Record<string, LiveTurn> {
  const settledChats = new Set(
    snapshot.chats
      .filter((chat) => liveTurns[chat.chat] !== undefined)
      .filter((chat) => isSettledIn(snapshot, chat, liveTurns[chat.chat]))
      .map((chat) => chat.chat)
  )
  return filterRecord(liveTurns, (chatId) => !settledChats.has(chatId))
}

function chooseSelectedChat(previous: string | null, chats: ChatSnapshot[]): string | null {
  if (chats.some((chat) => chat.chat === previous)) return previous
  return lastChatId(chats)
}

function isSupersededBy(
  known: ConnectionAssistant | undefined,
  { session, lastSequence }: SessionSnapshot
): boolean {
  if (!known) return false
  const isSameSession = known.snapshot.session === session
  const isOlder = lastSequence < known.snapshot.lastSequence
  return isSameSession && isOlder
}

function withReplayedOperationTimes(
  previous: AssistantStoreState,
  replayed: AssistantStoreState
): AssistantStoreState {
  return {
    ...replayed,
    operationsSince: withStateSince(previous.operationsSince, replayed.operations),
  }
}

export interface SnapshotApplication {
  connectionId: string
  snapshot: SessionSnapshot
}

function withSessionReplaced(
  state: AssistantStoreState,
  { connectionId, snapshot }: SnapshotApplication
): AssistantStoreState {
  const previous = state.connections[connectionId]
  const connection: ConnectionAssistant = {
    snapshot: snapshot,
    selectedChatId: chooseSelectedChat(previous?.selectedChatId ?? null, snapshot.chats),
  }
  const liveTurns = unsettledLiveTurns(state.liveTurns, snapshot)
  return {
    ...state,
    connections: { ...state.connections, [connectionId]: connection },
    approvals: {
      ...keepOtherSessions(state.approvals, snapshot.session, approvalSession),
      ...approvalsById(snapshot.pendingApprovals),
    },
    operations: {
      ...keepOtherSessions(state.operations, snapshot.session, operationSession),
      ...operationsById(snapshot.operations),
    },
    liveTurns: liveTurns,
    stepGroups: retainStepGroupPreferences(state.stepGroups, {
      chats: snapshot.chats,
      previousChats: previous?.snapshot.chats ?? [],
      liveTurns: liveTurns,
    }),
  }
}

export function withSnapshot(
  state: AssistantStoreState,
  application: SnapshotApplication
): AssistantStoreState {
  const { connectionId, snapshot } = application
  if (isSupersededBy(state.connections[connectionId], snapshot)) return state
  const missingEvents = state.recentEvents
    .filter((event) => event.session === snapshot.session)
    .filter((event) => !isHeldBySnapshot(snapshot, event))
  const replayed = replayEvents(withSessionReplaced(state, application), missingEvents)
  return withReplayedOperationTimes(state, replayed)
}

function sessionsKnownAfter(state: AssistantStoreState, sequence: number): Set<string> {
  const snapshots = Object.values(state.connections).map((connection) => connection.snapshot)
  const newerSnapshots = snapshots.filter((snapshot) => snapshot.lastSequence > sequence)
  return new Set(newerSnapshots.map((snapshot) => snapshot.session))
}

export function withActivity(
  state: AssistantStoreState,
  activity: ActivitySnapshot
): AssistantStoreState {
  const newerSessions = sessionsKnownAfter(state, activity.lastSequence)
  const isKnownNewer = (session: string) => newerSessions.has(session)
  const fetchedApprovals = activity.pendingApprovals.filter(
    (approval) => !isKnownNewer(approvalSession(approval))
  )
  const fetchedOperations = activity.operations.filter(
    (operation) => !isKnownNewer(operationSession(operation))
  )
  const loaded: AssistantStoreState = {
    ...state,
    directory: activity.sessions,
    approvals: {
      ...filterRecord(state.approvals, (_id, item) => isKnownNewer(approvalSession(item))),
      ...approvalsById(fetchedApprovals),
    },
    operations: {
      ...filterRecord(state.operations, (_id, item) => isKnownNewer(operationSession(item))),
      ...operationsById(fetchedOperations),
    },
    activityFeed: { ...state.activityFeed, loaded: true, error: null },
  }
  const missingEvents = state.recentEvents
    .filter((event) => event.sequence > activity.lastSequence)
    .filter((event) => !isKnownNewer(event.session))
  return withReplayedOperationTimes(state, replayEvents(loaded, missingEvents))
}
