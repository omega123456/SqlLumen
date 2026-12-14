import { useEffect, useMemo, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { CaretRight, ChatCircleText, ListChecks } from '@phosphor-icons/react'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_META,
  ASSISTANT_STATUS_ROW,
  ASSISTANT_SUBTLE_TEXT,
  ASSISTANT_SURFACE,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import {
  activityCounts,
  activityGroups,
  countsLabel,
  dismissActivityError,
  openActivity,
  reviewInChat,
  setActivityOpen,
  type ActivityGroup,
  type ActivityItem,
} from '../../stores/ai-store/activity'
import { useAssistantStore } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import { InfoBar } from '../common/InfoBar'
import { AiPanelHeader } from './AiPanelHeader'
import { QueryReview } from './QueryReview'

const STATUS_ENTRY =
  'group/activity flex shrink-0 cursor-pointer items-center gap-1 bg-transparent p-0 text-size-caption whitespace-nowrap text-light-on-surface-variant hover:text-light-primary dark:text-dark-on-surface-variant dark:hover:text-dark-primary'

const MODAL_DIALOG_SELECTOR =
  'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]'

function hasOpenModalDialog(): boolean {
  return document.querySelector(MODAL_DIALOG_SELECTOR) !== null
}

function useActivitySlices() {
  return useAssistantStore(
    useShallow((state) => ({
      approvals: state.approvals,
      operations: state.operations,
      operationsSince: state.operationsSince,
      connections: state.connections,
      directory: state.directory,
    }))
  )
}

function useCounts() {
  const slices = useActivitySlices()
  return useMemo(() => activityCounts(slices), [slices])
}

export function AssistantActivityStatusEntry() {
  const counts = useCounts()
  const label = countsLabel(counts)
  return (
    <Button
      variant="bare"
      className={joinClassNames([STATUS_ENTRY, FOCUS_RING])}
      aria-label={`Assistant activity: ${label}`}
      onClick={() => void openActivity()}
      data-testid="status-bar-assistant-activity"
    >
      <ListChecks size={12} aria-hidden />
      <span>{label}</span>
    </Button>
  )
}

function ActivityRow({ group, item }: { group: ActivityGroup; item: ActivityItem }) {
  return (
    <div className="flex flex-col gap-2" data-testid="ai-activity-item">
      <Button
        variant="bare"
        className={joinClassNames([
          ASSISTANT_META,
          'cursor-pointer self-start bg-transparent p-0 hover:underline',
          FOCUS_RING,
        ])}
        onClick={() => void reviewInChat({ connectionId: group.connectionId, chatId: item.chatId })}
        aria-label={`Review in chat ${item.chatTitle}`}
      >
        <ChatCircleText size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="truncate">
          {item.chatTitle}
          {item.operation?.details.target ? ` · ${item.operation.details.target}` : ''}
        </span>
      </Button>
      <QueryReview
        approval={item.approval}
        operation={item.operation}
        stateSince={item.stateSince}
        showTarget={false}
      />
    </div>
  )
}

function ActivityGroupSection({ group }: { group: ActivityGroup }) {
  return (
    <section className="flex flex-col gap-3.5" aria-label={group.label}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{group.label}</h3>
        <span className={ASSISTANT_SUBTLE_TEXT}>
          {group.runningCount} of {group.items.length} running
        </span>
      </div>
      {group.items.map((item) => (
        <ActivityRow key={item.key} group={group} item={item} />
      ))}
    </section>
  )
}

function ActivityBody() {
  const slices = useActivitySlices()
  const groups = useMemo(() => activityGroups(slices), [slices])
  const error = useAssistantStore((state) => state.activityError)
  return (
    <div
      className={joinClassNames(['flex flex-1 flex-col gap-3.5 overflow-y-auto p-3.5', SCROLLBAR])}
      data-testid="ai-activity-list"
    >
      {error && (
        <InfoBar
          severity="error"
          message={error}
          actions={
            <Button size="sm" onClick={dismissActivityError}>
              Dismiss
            </Button>
          }
        />
      )}
      {groups.length === 0 && (
        <p className={ASSISTANT_SUBTLE_TEXT}>No assistant work is waiting or running.</p>
      )}
      {groups.map((group) => (
        <ActivityGroupSection key={group.connectionId} group={group} />
      ))}
    </div>
  )
}

export function AssistantActivity() {
  const isOpen = useAssistantStore((state) => state.pane.activityOpen)
  const counts = useCounts()
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const opener = document.activeElement
    returnFocusRef.current = opener instanceof HTMLElement ? opener : null
    panelRef.current?.focus()
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const handledElsewhere = event.defaultPrevented || hasOpenModalDialog()
      if (handledElsewhere) return
      setActivityOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('keydown', closeOnEscape)
      returnFocusRef.current?.focus()
    }
  }, [isOpen])

  if (!isOpen) return null
  return (
    <div
      className="absolute inset-y-0 right-0 z-30 flex w-assistant-pane max-w-viewport-cap border-l border-light-stroke-divider shadow-light-flyout dark:border-dark-stroke-divider dark:shadow-dark-flyout"
      role="dialog"
      aria-label="Assistant activity"
      data-testid="ai-activity-panel"
    >
      <section
        ref={panelRef}
        tabIndex={-1}
        className={joinClassNames([ASSISTANT_SURFACE, 'flex-1 outline-none'])}
      >
        <AiPanelHeader
          icon={<ListChecks size={16} weight="regular" />}
          title="Assistant activity"
          closeLabel="Close assistant activity"
          onClose={() => setActivityOpen(false)}
          testId="ai-activity-header"
        />
        <ActivityBody />
        <div className={ASSISTANT_STATUS_ROW} role="status" aria-live="polite">
          <ListChecks size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
          <span className="text-light-primary dark:text-dark-primary">
            {countsLabel(counts)} · All connections
          </span>
          <CaretRight size={12} aria-hidden />
        </div>
      </section>
    </div>
  )
}
