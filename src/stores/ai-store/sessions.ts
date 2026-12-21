import { create } from 'zustand'
import {
  createChat,
  deleteChat,
  fetchSessionSnapshot,
  sendTurn,
  stopTurn,
  type ApprovalSnapshot,
  type ChatKey,
  type ChatSnapshot,
  type OperationMetrics,
  type OperationSnapshot,
  type OperationTerminal,
  type RecordedResult,
  type SessionDirectoryEntry,
  type SessionSnapshot,
  type TurnOutcome,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { filterRecord, withoutKey } from '../../lib/record-utils'
import { INITIAL_ACTIVITY_FEED, type ActivityFeedStatus } from './activity-sections'
import { INITIAL_PANE_LAYOUT, type PaneLayout } from './pane-layout'
import type { SlashMenuItem } from '../../lib/slash-commands'
import {
  retainStepGroupPreferences,
  withStepGroupPreference,
  type StepGroupPreference,
  type StepGroupPreferences,
} from './step-group-preferences'
import type { LiveTurn } from './live-turn'

export type { LiveEntry, LiveToolCall, LiveToolState, LiveTurn, WaitingPhase } from './live-turn'

export type ComposerCommand = SlashMenuItem

export interface ChatOutcome {
  outcome: TurnOutcome
  roundLimit: number
  error: string | null
  question: string | null
}

export interface FinishedOperation {
  operation: OperationSnapshot
  terminal: OperationTerminal
  metrics: OperationMetrics
}

export interface ConnectionAssistant {
  snapshot: SessionSnapshot
  selectedChatId: string | null
  appliedThrough: number
}

export interface AttachedSelection {
  tabId: string
  sql: string
  range: {
    startLineNumber: number
    startColumn: number
    endLineNumber: number
    endColumn: number
  }
}

export interface AssistantStoreState {
  connections: Record<string, ConnectionAssistant>
  drafts: Record<string, string>
  composerCommands: Record<string, ComposerCommand>
  liveTurns: Record<string, LiveTurn>
  outcomes: Record<string, ChatOutcome>
  stepGroups: StepGroupPreferences
  evidence: Record<string, RecordedResult>
  approvals: Record<string, ApprovalSnapshot>
  operations: Record<string, OperationSnapshot>
  operationsSince: Record<string, OperationStateSince>
  finishedOperations: Record<string, FinishedOperation>
  connectionErrors: Record<string, string>
  pendingAttachments: Record<string, AttachedSelection>
  chatAttachments: Record<string, AttachedSelection>
  pane: PaneLayout
  directory: SessionDirectoryEntry[]
  activityFeed: ActivityFeedStatus
  lastSequence: number
}

export function initialAssistantState(): AssistantStoreState {
  return {
    connections: {},
    drafts: {},
    composerCommands: {},
    liveTurns: {},
    outcomes: {},
    stepGroups: {},
    evidence: {},
    approvals: {},
    operations: {},
    operationsSince: {},
    finishedOperations: {},
    connectionErrors: {},
    pendingAttachments: {},
    chatAttachments: {},
    pane: INITIAL_PANE_LAYOUT,
    directory: [],
    activityFeed: INITIAL_ACTIVITY_FEED,
    lastSequence: 0,
  }
}

export const useAssistantStore = create<AssistantStoreState>()(() => initialAssistantState())

export function setStepGroupPreference(
  chatId: string,
  groupKey: string,
  preference: StepGroupPreference
): void {
  useAssistantStore.setState(({ stepGroups }) => ({
    stepGroups: withStepGroupPreference(stepGroups, { chatId, groupKey, preference }),
  }))
}

export const evidenceKey = (chatId: string, callId: string): string => `${chatId}:${callId}`

function keepOtherSessions<TItem>(
  items: Record<string, TItem>,
  session: string,
  sessionOf: (item: TItem) => string
): Record<string, TItem> {
  return filterRecord(items, (_key, item) => sessionOf(item) !== session)
}

const approvalSession = (approval: ApprovalSnapshot): string => approval.request.identity.session
const operationSession = (operation: OperationSnapshot): string => operation.identity.session
const lastChatId = (chats: ChatSnapshot[]): string | null => chats[chats.length - 1]?.chat ?? null

function approvalsWithSnapshot(
  approvals: Record<string, ApprovalSnapshot>,
  snapshot: SessionSnapshot
): Record<string, ApprovalSnapshot> {
  const merged = keepOtherSessions(approvals, snapshot.session, approvalSession)
  for (const approval of snapshot.pendingApprovals) merged[approval.approvalId] = approval
  return merged
}

function operationsWithSnapshot(
  operations: Record<string, OperationSnapshot>,
  snapshot: SessionSnapshot
): Record<string, OperationSnapshot> {
  const merged = keepOtherSessions(operations, snapshot.session, operationSession)
  for (const operation of snapshot.operations) merged[operation.operationId] = operation
  return merged
}

function liveTurnsWithSnapshot(
  liveTurns: Record<string, LiveTurn>,
  snapshot: SessionSnapshot
): Record<string, LiveTurn> {
  const kept = { ...liveTurns }
  for (const chat of snapshot.chats) {
    if (chat.activeTurn === null) delete kept[chat.chat]
  }
  return kept
}

function chooseSelectedChat(previous: string | null, chats: ChatSnapshot[]): string | null {
  if (chats.some((chat) => chat.chat === previous)) return previous
  return lastChatId(chats)
}

export interface OperationStateSince {
  state: OperationSnapshot['state']['state']
  since: number
}

export function withStateSince(
  previous: Record<string, OperationStateSince>,
  operations: Record<string, OperationSnapshot>
): Record<string, OperationStateSince> {
  const now = Date.now()
  const next: Record<string, OperationStateSince> = {}
  for (const [operationId, operation] of Object.entries(operations)) {
    const known = previous[operationId]
    const unchanged = known?.state === operation.state.state
    next[operationId] = unchanged ? known : { state: operation.state.state, since: now }
  }
  return next
}

export interface SnapshotApplication {
  connectionId: string
  snapshot: SessionSnapshot
}

export function withSnapshot(
  state: AssistantStoreState,
  { connectionId, snapshot }: SnapshotApplication
): Partial<AssistantStoreState> {
  const previous = state.connections[connectionId]
  const connection: ConnectionAssistant = {
    snapshot: snapshot,
    selectedChatId: chooseSelectedChat(previous?.selectedChatId ?? null, snapshot.chats),
    appliedThrough: snapshot.lastSequence,
  }
  const operations = operationsWithSnapshot(state.operations, snapshot)
  const liveTurns = liveTurnsWithSnapshot(state.liveTurns, snapshot)
  return {
    connections: { ...state.connections, [connectionId]: connection },
    approvals: approvalsWithSnapshot(state.approvals, snapshot),
    operations: operations,
    operationsSince: withStateSince(state.operationsSince, operations),
    liveTurns: liveTurns,
    stepGroups: retainStepGroupPreferences(state.stepGroups, {
      chats: snapshot.chats,
      previousChats: previous?.snapshot.chats ?? [],
      liveTurns: liveTurns,
    }),
  }
}

export function applySnapshot(application: SnapshotApplication): void {
  useAssistantStore.setState((state) => withSnapshot(state, application))
}

export function reportConnectionError(connectionId: string, error: unknown): void {
  const message = toErrorMessage(error)
  logFrontend('warn', `[assistant] ${message}`)
  useAssistantStore.setState((state) => ({
    connectionErrors: { ...state.connectionErrors, [connectionId]: message },
  }))
}

export function dismissConnectionError(connectionId: string): void {
  useAssistantStore.setState((state) => ({
    connectionErrors: withoutKey(state.connectionErrors, connectionId),
  }))
}

export async function refreshConnection(connectionId: string): Promise<SessionSnapshot | null> {
  try {
    const snapshot = await fetchSessionSnapshot(connectionId)
    if (!snapshot) return null
    applySnapshot({ connectionId: connectionId, snapshot: snapshot })
    return snapshot
  } catch (error) {
    reportConnectionError(connectionId, error)
    return null
  }
}

export async function refreshAllConnections(): Promise<void> {
  const connectionIds = Object.keys(useAssistantStore.getState().connections)
  await Promise.all(connectionIds.map(refreshConnection))
}

export function connectionForSession(session: string): string | null {
  const entries = Object.entries(useAssistantStore.getState().connections)
  const found = entries.find(([, connection]) => connection.snapshot.session === session)
  return found?.[0] ?? null
}

export async function newChat(connectionId: string): Promise<void> {
  const connection = useAssistantStore.getState().connections[connectionId]
  if (!connection) return
  try {
    const snapshot = await createChat({ session: connection.snapshot.session, title: null })
    applySnapshot({ connectionId: connectionId, snapshot: snapshot })
    selectChat(connectionId, lastChatId(snapshot.chats))
  } catch (error) {
    reportConnectionError(connectionId, error)
  }
}

export async function ensureConnectionChat(connectionId: string): Promise<void> {
  const snapshot = await refreshConnection(connectionId)
  if (!snapshot) return
  const hasChats = snapshot.chats.length > 0
  if (hasChats) return
  await newChat(connectionId)
}

export function selectChat(connectionId: string, chatId: string | null): void {
  useAssistantStore.setState((state) => {
    const connection = state.connections[connectionId]
    if (!connection) return {}
    return {
      connections: {
        ...state.connections,
        [connectionId]: { ...connection, selectedChatId: chatId },
      },
    }
  })
}

function chatKeyFor(connectionId: string, chatId: string): ChatKey | null {
  const connection = useAssistantStore.getState().connections[connectionId]
  if (!connection) return null
  return { session: connection.snapshot.session, chat: chatId }
}

function withoutChatState(state: AssistantStoreState, chatId: string) {
  const prefix = `${chatId}:`
  return {
    liveTurns: withoutKey(state.liveTurns, chatId),
    outcomes: withoutKey(state.outcomes, chatId),
    stepGroups: withoutKey(state.stepGroups, chatId),
    chatAttachments: withoutKey(state.chatAttachments, chatId),
    evidence: filterRecord(state.evidence, (key) => !key.startsWith(prefix)),
    finishedOperations: filterRecord(
      state.finishedOperations,
      (_key, item) => item.operation.identity.chat !== chatId
    ),
  }
}

export async function removeChat(connectionId: string, chatId: string): Promise<void> {
  const key = chatKeyFor(connectionId, chatId)
  if (!key) return
  try {
    const snapshot = await deleteChat(key)
    useAssistantStore.setState((state) => withoutChatState(state, chatId))
    applySnapshot({ connectionId: connectionId, snapshot: snapshot })
  } catch (error) {
    reportConnectionError(connectionId, error)
  }
}

export function setDraft(connectionId: string, draft: string): void {
  useAssistantStore.setState((state) => ({ drafts: { ...state.drafts, [connectionId]: draft } }))
}

export interface QuestionSubmission {
  connectionId: string
  chatId: string
  question: string
  skill?: string
}

function takePendingAttachment(connectionId: string): AttachedSelection | null {
  const attachment = useAssistantStore.getState().pendingAttachments[connectionId] ?? null
  useAssistantStore.setState((state) => ({
    pendingAttachments: withoutKey(state.pendingAttachments, connectionId),
  }))
  return attachment
}

function recordChatAttachment(chatId: string, attachment: AttachedSelection | null): void {
  if (!attachment) return
  useAssistantStore.setState((state) => ({
    chatAttachments: { ...state.chatAttachments, [chatId]: attachment },
  }))
}

export async function askQuestion(submission: QuestionSubmission): Promise<boolean> {
  const { connectionId, chatId, question, skill } = submission
  const key = chatKeyFor(connectionId, chatId)
  if (!key) return false
  const attachment = takePendingAttachment(connectionId)
  useAssistantStore.setState((state) => ({ outcomes: withoutKey(state.outcomes, chatId) }))
  try {
    const sent = await sendTurn({
      session: key.session,
      chat: key.chat,
      question: question,
      attachment: attachment ? { tabId: attachment.tabId, sql: attachment.sql } : null,
      skill: skill ?? null,
    })
    recordChatAttachment(chatId, attachment)
    useAssistantStore.setState((state) => ({
      composerCommands: withoutKey(state.composerCommands, connectionId),
    }))
    applySnapshot({ connectionId: connectionId, snapshot: sent.snapshot })
    return true
  } catch (error) {
    reportConnectionError(connectionId, error)
    return false
  }
}

export async function stopChatTurn(connectionId: string, chatId: string): Promise<void> {
  const key = chatKeyFor(connectionId, chatId)
  if (!key) return
  try {
    await stopTurn(key)
  } catch (error) {
    reportConnectionError(connectionId, error)
  }
}

export function selectedChatOf(connectionId: string | null): ChatSnapshot | null {
  if (!connectionId) return null
  const connection = useAssistantStore.getState().connections[connectionId]
  if (!connection) return null
  return connection.snapshot.chats.find((chat) => chat.chat === connection.selectedChatId) ?? null
}

export function forgetConnection(connectionId: string): void {
  useAssistantStore.setState((state) => {
    const connection = state.connections[connectionId]
    const session = connection?.snapshot.session
    const droppedChats = new Set(connection?.snapshot.chats.map((chat) => chat.chat) ?? [])
    const keepChat = (chatId: string) => !droppedChats.has(chatId)
    const operations = session
      ? keepOtherSessions(state.operations, session, operationSession)
      : state.operations
    return {
      connections: withoutKey(state.connections, connectionId),
      connectionErrors: withoutKey(state.connectionErrors, connectionId),
      drafts: withoutKey(state.drafts, connectionId),
      composerCommands: withoutKey(state.composerCommands, connectionId),
      pendingAttachments: withoutKey(state.pendingAttachments, connectionId),
      liveTurns: filterRecord(state.liveTurns, keepChat),
      outcomes: filterRecord(state.outcomes, keepChat),
      stepGroups: filterRecord(state.stepGroups, keepChat),
      chatAttachments: filterRecord(state.chatAttachments, keepChat),
      evidence: filterRecord(state.evidence, (key) => keepChat(key.split(':')[0])),
      approvals: session
        ? keepOtherSessions(state.approvals, session, approvalSession)
        : state.approvals,
      operations: operations,
      operationsSince: withStateSince(state.operationsSince, operations),
      finishedOperations: session
        ? keepOtherSessions(
            state.finishedOperations,
            session,
            (item) => item.operation.identity.session
          )
        : state.finishedOperations,
      pane: {
        ...state.pane,
        openConnections: withoutKey(state.pane.openConnections, connectionId),
      },
    }
  })
}

export function resetAssistantStore(): void {
  useAssistantStore.setState(initialAssistantState())
}
