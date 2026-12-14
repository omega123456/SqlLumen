import { cursorToOffset } from '../../components/query-editor/sql-parser-utils'
import { isAiLockStatus } from '../../lib/query-tab-status'
import { withoutKey } from '../../lib/record-utils'
import { useQueryStore } from '../query-store'
import { useAssistantStore, type AssistantStoreState, type AttachedSelection } from './sessions'

export type AttachmentRange = AttachedSelection['range']

export type DiffAvailability = 'available' | 'noAttachment' | 'detached' | 'inactive' | 'changed'

export const DIFF_WITHHELD_MESSAGES: Record<Exclude<DiffAvailability, 'available'>, string> = {
  noAttachment: 'Attach SQL from an editor to compare a suggestion.',
  detached: 'The editor this chat was attached to is closed.',
  inactive: 'Switch to the attached editor to compare.',
  changed: 'The attached SQL changed. Attach it again to compare.',
}

export interface PendingAttachment {
  connectionId: string
  selection: AttachedSelection
}

export function attachSelection({ connectionId, selection }: PendingAttachment): void {
  useAssistantStore.setState((state) => ({
    pendingAttachments: { ...state.pendingAttachments, [connectionId]: selection },
  }))
}

export function clearPendingAttachment(connectionId: string): void {
  useAssistantStore.setState((state) => ({
    pendingAttachments: withoutKey(state.pendingAttachments, connectionId),
  }))
}

function withoutTab(
  attachments: Record<string, AttachedSelection>,
  tabId: string
): Record<string, AttachedSelection> {
  const kept: Record<string, AttachedSelection> = {}
  for (const [ownerId, attachment] of Object.entries(attachments)) {
    if (attachment.tabId !== tabId) kept[ownerId] = attachment
  }
  return kept
}

export function detachTab(tabId: string): void {
  useAssistantStore.setState((state) => ({
    pendingAttachments: withoutTab(state.pendingAttachments, tabId),
    chatAttachments: withoutTab(state.chatAttachments, tabId),
  }))
}

export function textInRange(content: string, range: AttachmentRange): string {
  const start = cursorToOffset(content, range.startLineNumber, range.startColumn)
  const end = cursorToOffset(content, range.endLineNumber, range.endColumn)
  return content.slice(start, end)
}

export interface AttachmentCheck {
  attachment: AttachedSelection | undefined
  editorContent: string | undefined
  activeTabId: string | null
}

export function attachmentDiffStatus({
  attachment,
  editorContent,
  activeTabId,
}: AttachmentCheck): DiffAvailability {
  if (!attachment) return 'noAttachment'
  if (editorContent === undefined) return 'detached'
  const currentText = textInRange(editorContent, attachment.range)
  if (currentText !== attachment.sql) return 'changed'
  return attachment.tabId === activeTabId ? 'available' : 'inactive'
}

function editorContentOf(attachment: AttachedSelection | undefined): string | undefined {
  if (!attachment) return undefined
  return useQueryStore.getState().tabs[attachment.tabId]?.content
}

export interface DiffTarget {
  chatId: string
  activeTabId: string | null
}

export function diffAvailability(
  state: AssistantStoreState,
  { chatId, activeTabId }: DiffTarget
): DiffAvailability {
  const attachment = state.chatAttachments[chatId]
  return attachmentDiffStatus({
    attachment: attachment,
    editorContent: editorContentOf(attachment),
    activeTabId: activeTabId,
  })
}

export interface AppliedSuggestion {
  tabId: string
  previousRange: AttachmentRange
  replacement: AttachedSelection
}

function hasSameRange(left: AttachmentRange, right: AttachmentRange): boolean {
  const sameStart =
    left.startLineNumber === right.startLineNumber && left.startColumn === right.startColumn
  const sameEnd = left.endLineNumber === right.endLineNumber && left.endColumn === right.endColumn
  return sameStart && sameEnd
}

export function recordAppliedSuggestion(applied: AppliedSuggestion): void {
  useAssistantStore.setState((state) => {
    const chatAttachments = { ...state.chatAttachments }
    for (const [chatId, attachment] of Object.entries(chatAttachments)) {
      const isApplied =
        attachment.tabId === applied.tabId && hasSameRange(attachment.range, applied.previousRange)
      if (isApplied) chatAttachments[chatId] = applied.replacement
    }
    return { chatAttachments: chatAttachments }
  })
}

export function markReviewing(tabId: string): void {
  useQueryStore.getState().setTabStatus(tabId, 'ai-reviewing')
}

export function restoreTabStatus(tabId: string): void {
  const queryTab = useQueryStore.getState().tabs[tabId]
  if (!queryTab) return
  if (isAiLockStatus(queryTab.tabStatus)) {
    useQueryStore.getState().setTabStatus(tabId, queryTab.prevTabStatus)
  }
}
