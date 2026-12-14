import {
  decideApproval,
  fetchActivity,
  stopOperation,
  type ApprovalDecision,
  type ApprovalSnapshot,
  type OperationSnapshot,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { useConnectionStore } from '../connection-store'
import { setSetting } from '../../lib/tauri-commands'
import {
  ensureConnectionChat,
  reportConnectionError,
  selectChat,
  useAssistantStore,
  withStateSince,
  type AssistantStoreState,
} from './sessions'

export interface ActivityItem {
  key: string
  chatId: string
  chatTitle: string
  operation: OperationSnapshot | null
  approval: ApprovalSnapshot | null
  stateSince: number | null
}

export interface ActivityGroup {
  connectionId: string
  label: string
  runningCount: number
  items: ActivityItem[]
}

export interface ActivityCounts {
  pending: number
  running: number
}

export type ActivitySource = Pick<
  AssistantStoreState,
  'approvals' | 'operations' | 'operationsSince' | 'connections' | 'directory'
>

const RUNNING_STATES = new Set<OperationSnapshot['state']['state']>([
  'running',
  'stopping',
  'stopFailed',
])

function isRunning(operation: OperationSnapshot): boolean {
  return RUNNING_STATES.has(operation.state.state)
}

export function activityCounts(state: ActivitySource): ActivityCounts {
  const operations = Object.values(state.operations)
  return {
    pending: Object.keys(state.approvals).length,
    running: operations.filter(isRunning).length,
  }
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

function approvalForCall(state: ActivitySource, call: string): ApprovalSnapshot | null {
  const approvals = Object.values(state.approvals)
  return approvals.find((approval) => approval.request.identity.call === call) ?? null
}

function operationItems(state: ActivitySource): ActivityItem[] {
  return Object.values(state.operations).map((operation) => ({
    key: operation.operationId,
    chatId: operation.identity.chat,
    chatTitle: chatTitleFor(state, operation.identity.chat),
    operation: operation,
    approval: approvalForCall(state, operation.identity.call),
    stateSince: state.operationsSince[operation.operationId]?.since ?? null,
  }))
}

function orphanApprovalItems(state: ActivitySource): ActivityItem[] {
  const operationCalls = new Set(
    Object.values(state.operations).map((operation) => operation.identity.call)
  )
  return Object.values(state.approvals)
    .filter((approval) => !operationCalls.has(approval.request.identity.call))
    .map((approval) => ({
      key: approval.approvalId,
      chatId: approval.request.identity.chat,
      chatTitle: chatTitleFor(state, approval.request.identity.chat),
      operation: null,
      approval: approval,
      stateSince: null,
    }))
}

function itemConnectionId(item: ActivityItem): string {
  const identity = item.operation?.identity ?? item.approval?.request.identity
  return identity?.connectionId ?? ''
}

export function activityGroups(state: ActivitySource): ActivityGroup[] {
  const groups = new Map<string, ActivityGroup>()
  for (const item of [...operationItems(state), ...orphanApprovalItems(state)]) {
    const connectionId = itemConnectionId(item)
    const group = groups.get(connectionId) ?? {
      connectionId: connectionId,
      label: connectionLabelFor(state, connectionId),
      runningCount: 0,
      items: [],
    }
    const countsAsRunning = item.operation !== null && isRunning(item.operation)
    group.items.push(item)
    group.runningCount += countsAsRunning ? 1 : 0
    groups.set(connectionId, group)
  }
  return [...groups.values()].sort((left, right) => left.label.localeCompare(right.label))
}

export function countsLabel(counts: ActivityCounts): string {
  const pending = counts.pending > 0 ? ` · ${counts.pending} pending` : ''
  return `${counts.running} running${pending}`
}

export async function loadActivity(): Promise<void> {
  try {
    const activity = await fetchActivity()
    useAssistantStore.setState((state) => {
      const approvals = Object.fromEntries(
        activity.pendingApprovals.map((approval) => [approval.approvalId, approval])
      )
      const operations = Object.fromEntries(
        activity.operations.map((operation) => [operation.operationId, operation])
      )
      return {
        directory: activity.sessions,
        approvals: approvals,
        operations: operations,
        operationsSince: withStateSince(state.operationsSince, operations),
        activityError: null,
      }
    })
  } catch (error) {
    reportActivityError(error)
  }
}

function reportActivityError(error: unknown): void {
  const message = toErrorMessage(error)
  logFrontend('warn', `[assistant] ${message}`)
  useAssistantStore.setState({ activityError: message })
}

export function dismissActivityError(): void {
  useAssistantStore.setState({ activityError: null })
}

export function setActivityOpen(open: boolean): void {
  useAssistantStore.setState((state) => ({ pane: { ...state.pane, activityOpen: open } }))
}

export async function openActivity(): Promise<void> {
  setActivityOpen(true)
  await loadActivity()
}

export async function stopActivityOperation(operationId: string): Promise<void> {
  try {
    const stopping = await stopOperation(operationId)
    if (!stopping) await loadActivity()
  } catch (error) {
    reportActivityError(error)
  }
}

export interface ApprovalAnswer {
  approval: ApprovalSnapshot
  decision: ApprovalDecision
}

export async function answerApproval({ approval, decision }: ApprovalAnswer): Promise<void> {
  const identity = approval.request.identity
  try {
    await decideApproval({
      approvalId: approval.approvalId,
      session: identity.session,
      chat: identity.chat,
      fingerprint: approval.fingerprint,
      decision: decision,
    })
  } catch (error) {
    reportConnectionError(identity.connectionId, error)
    await loadActivity()
  }
}

export interface ReviewTarget {
  connectionId: string
  chatId: string
}

export async function reviewInChat(target: ReviewTarget): Promise<void> {
  useConnectionStore.getState().switchTab(target.connectionId)
  setActivityOpen(false)
  await openPane(target.connectionId)
  selectChat(target.connectionId, target.chatId)
}

export function isPaneOpen(state: AssistantStoreState, connectionId: string): boolean {
  return state.pane.openConnections[connectionId] === true
}

export function setPaneOpen(connectionId: string, open: boolean): void {
  useAssistantStore.setState((state) => ({
    pane: {
      ...state.pane,
      openConnections: { ...state.pane.openConnections, [connectionId]: open },
    },
  }))
}

export async function openPane(connectionId: string): Promise<void> {
  setPaneOpen(connectionId, true)
  await ensureConnectionChat(connectionId)
}

export const PANE_WIDTH_SETTING_KEY = 'ai.paneWidth'
const PANE_WIDTH_SAVE_DELAY_MS = 500

let paneWidthSaveTimer: ReturnType<typeof setTimeout> | null = null

export function setPaneWidth(widthPx: number): void {
  useAssistantStore.setState((state) => ({ pane: { ...state.pane, widthPx: widthPx } }))
}

function savePaneWidth(widthPx: number): void {
  setSetting(PANE_WIDTH_SETTING_KEY, String(widthPx)).catch((error: unknown) => {
    logFrontend('warn', `[assistant] Saving the pane width failed: ${toErrorMessage(error)}`)
  })
}

export function rememberPaneWidth(widthPx: number): void {
  const rounded = Math.round(widthPx)
  if (rounded <= 0) return
  const currentWidth = useAssistantStore.getState().pane.widthPx
  if (rounded === currentWidth) return
  setPaneWidth(rounded)
  if (paneWidthSaveTimer !== null) clearTimeout(paneWidthSaveTimer)
  paneWidthSaveTimer = setTimeout(() => {
    paneWidthSaveTimer = null
    savePaneWidth(rounded)
  }, PANE_WIDTH_SAVE_DELAY_MS)
}

export function restorePaneWidth(savedWidth: string): void {
  const parsed = Number.parseInt(savedWidth, 10)
  if (!Number.isFinite(parsed)) return
  if (parsed <= 0) return
  setPaneWidth(parsed)
}
