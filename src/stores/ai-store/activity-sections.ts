import type {
  ApprovalSnapshot,
  CallIdentity,
  OperationSnapshot,
  OperationState,
} from '../../lib/ai-commands'
import type { AssistantStoreState } from './sessions'

export interface ActivityItem {
  key: string
  call: string
  chatId: string
  chatTitle: string
  connectionId: string
  connectionLabel: string
  operation: OperationSnapshot | null
  approval: ApprovalSnapshot | null
  stateSince: number | null
}

export interface ActivityFeedStatus {
  loaded: boolean
  error: string | null
  rowErrors: Record<string, string>
}

export const INITIAL_ACTIVITY_FEED: ActivityFeedStatus = {
  loaded: false,
  error: null,
  rowErrors: {},
}

export interface ApprovalItem extends ActivityItem {
  approval: ApprovalSnapshot
}

export interface ProgressItem extends ActivityItem {
  operation: OperationSnapshot
}

export interface ActivitySections {
  needsYou: ApprovalItem[]
  inProgress: ProgressItem[]
  spansConnections: boolean
}

export interface ActivityCounts {
  needsApproval: number
  stopFailed: number
  running: number
  queued: number
}

export type ActivitySource = Pick<
  AssistantStoreState,
  'approvals' | 'operations' | 'operationsSince' | 'connections' | 'directory'
>

type OperationStateName = OperationState['state']

const STOP_FAILED_STATES: ReadonlySet<OperationStateName> = new Set(['stopFailed'])
const RUNNING_STATES: ReadonlySet<OperationStateName> = new Set(['running', 'stopping'])
const QUEUED_STATES: ReadonlySet<OperationStateName> = new Set(['queued'])

const UNKNOWN_START = Number.POSITIVE_INFINITY

interface ItemParts {
  key: string
  identity: CallIdentity
  operation: OperationSnapshot | null
  approval: ApprovalSnapshot | null
}

function chatTitleFor(state: ActivitySource, chatId: string): string {
  for (const connection of Object.values(state.connections)) {
    const chat = connection.snapshot.chats.find((candidate) => candidate.chat === chatId)
    if (chat) return chat.title
  }
  for (const session of state.directory) {
    const chat = session.chats.find((candidate) => candidate.chat === chatId)
    if (chat) return chat.title
  }
  return ''
}

function connectionLabelFor(state: ActivitySource, connectionId: string): string {
  const loaded = state.connections[connectionId]
  if (loaded) return loaded.snapshot.info.label
  const listed = state.directory.find((session) => session.info.connectionId === connectionId)
  return listed?.info.label ?? connectionId
}

function stateSinceFor(state: ActivitySource, operation: OperationSnapshot | null): number | null {
  if (!operation) return null
  return state.operationsSince[operation.operationId]?.since ?? null
}

function activityItem(state: ActivitySource, parts: ItemParts): ActivityItem {
  return {
    key: parts.key,
    call: parts.identity.call,
    chatId: parts.identity.chat,
    chatTitle: chatTitleFor(state, parts.identity.chat),
    connectionId: parts.identity.connectionId,
    connectionLabel: connectionLabelFor(state, parts.identity.connectionId),
    operation: parts.operation,
    approval: parts.approval,
    stateSince: stateSinceFor(state, parts.operation),
  }
}

function approvalForCall(state: ActivitySource, call: string): ApprovalSnapshot | null {
  const approvals = Object.values(state.approvals)
  return approvals.find((approval) => approval.request.identity.call === call) ?? null
}

function operationItems(state: ActivitySource): ActivityItem[] {
  return Object.values(state.operations).map((operation) =>
    activityItem(state, {
      key: operation.operationId,
      identity: operation.identity,
      operation: operation,
      approval: approvalForCall(state, operation.identity.call),
    })
  )
}

function orphanApprovalItems(state: ActivitySource): ActivityItem[] {
  const operationCalls = new Set(
    Object.values(state.operations).map((operation) => operation.identity.call)
  )
  return Object.values(state.approvals)
    .filter((approval) => !operationCalls.has(approval.request.identity.call))
    .map((approval) =>
      activityItem(state, {
        key: approval.approvalId,
        identity: approval.request.identity,
        operation: null,
        approval: approval,
      })
    )
}

function startedAt(item: ActivityItem): number {
  return item.stateSince ?? UNKNOWN_START
}

function oldestFirst(left: ActivityItem, right: ActivityItem): number {
  return startedAt(left) - startedAt(right)
}

function isAwaitingApproval(item: ActivityItem): boolean {
  const state = item.operation?.state.state ?? 'awaitingApproval'
  return state === 'awaitingApproval'
}

function needsApproval(item: ActivityItem): item is ApprovalItem {
  return item.approval !== null && isAwaitingApproval(item)
}

function isInProgress(item: ActivityItem): item is ProgressItem {
  return item.operation !== null && !isAwaitingApproval(item)
}

function connectionCount(items: ActivityItem[]): number {
  return new Set(items.map((item) => item.connectionId)).size
}

export function activitySections(state: ActivitySource): ActivitySections {
  const items = [...operationItems(state), ...orphanApprovalItems(state)]
  const needsYou = items.filter(needsApproval).sort(oldestFirst)
  const inProgress = items.filter(isInProgress).sort(oldestFirst)
  return {
    needsYou: needsYou,
    inProgress: inProgress,
    spansConnections: connectionCount([...needsYou, ...inProgress]) > 1,
  }
}

function countInStates(items: ProgressItem[], states: ReadonlySet<OperationStateName>): number {
  return items.filter((item) => states.has(item.operation.state.state)).length
}

export function activityCounts(sections: ActivitySections): ActivityCounts {
  return {
    needsApproval: sections.needsYou.length,
    stopFailed: countInStates(sections.inProgress, STOP_FAILED_STATES),
    running: countInStates(sections.inProgress, RUNNING_STATES),
    queued: countInStates(sections.inProgress, QUEUED_STATES),
  }
}
