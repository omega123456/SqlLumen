import {
  decideApproval,
  fetchActivity,
  stopOperation,
  type ApprovalDecision,
  type ApprovalSnapshot,
} from '../../lib/ai-commands'
import { logFrontend } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { withoutKey } from '../../lib/record-utils'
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
import type { ActivityFeedStatus } from './activity-sections'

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
        activityFeed: { ...state.activityFeed, loaded: true, error: null },
      }
    })
  } catch (error) {
    reportActivityError(error)
  }
}

function updateActivityFeed(change: Partial<ActivityFeedStatus>): void {
  useAssistantStore.setState((state) => ({ activityFeed: { ...state.activityFeed, ...change } }))
}

function reportActivityError(error: unknown): void {
  const message = toErrorMessage(error)
  logFrontend('warn', `[assistant] ${message}`)
  updateActivityFeed({ loaded: true, error: message })
}

export function dismissActivityError(): void {
  updateActivityFeed({ error: null })
}

function clearRowError(call: string): void {
  useAssistantStore.setState((state) => ({
    activityFeed: {
      ...state.activityFeed,
      rowErrors: withoutKey(state.activityFeed.rowErrors, call),
    },
  }))
}

function recordRowError(call: string, error: unknown): void {
  const message = toErrorMessage(error)
  useAssistantStore.setState((state) => ({
    activityFeed: {
      ...state.activityFeed,
      rowErrors: { ...state.activityFeed.rowErrors, [call]: message },
    },
  }))
}

export function setActivityOpen(open: boolean): void {
  useAssistantStore.setState((state) => ({ pane: { ...state.pane, activityOpen: open } }))
}

export async function openActivity(): Promise<void> {
  setActivityOpen(true)
  await loadActivity()
}

export interface OperationStop {
  operationId: string
  call: string
}

export async function stopActivityOperation({ operationId, call }: OperationStop): Promise<void> {
  clearRowError(call)
  try {
    const stopping = await stopOperation(operationId)
    if (!stopping) await loadActivity()
  } catch (error) {
    logFrontend('warn', `[assistant] ${toErrorMessage(error)}`)
    recordRowError(call, error)
  }
}

export interface ApprovalAnswer {
  approval: ApprovalSnapshot
  decision: ApprovalDecision
}

export async function answerApproval({ approval, decision }: ApprovalAnswer): Promise<void> {
  const identity = approval.request.identity
  clearRowError(identity.call)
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
    recordRowError(identity.call, error)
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
  requestComposerFocus(target.connectionId)
}

function setComposerFocusConnection(connectionId: string | null): void {
  useAssistantStore.setState((state) => ({
    pane: { ...state.pane, composerFocusConnection: connectionId },
  }))
}

export function requestComposerFocus(connectionId: string): void {
  setComposerFocusConnection(connectionId)
}

export function clearComposerFocusRequest(): void {
  setComposerFocusConnection(null)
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
