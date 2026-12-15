import { useRef, type ReactNode, type RefObject } from 'react'
import { ListChecks, X } from '@phosphor-icons/react'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { ASSISTANT_ACCENT_ICON, ASSISTANT_SUBTLE_TEXT } from '../../lib/class-names-assistant'
import { dismissActivityError, loadActivity } from '../../stores/ai-store/activity'
import type {
  ActivityItem,
  ApprovalItem,
  ProgressItem,
} from '../../stores/ai-store/activity-sections'
import { useAssistantStore } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import { IconButton } from '../common/IconButton'
import { InfoBar } from '../common/InfoBar'
import {
  ACTIVITY_FLYOUT_ID,
  closeActivityToTrigger,
  useTriggerRightInset,
} from './activity/activity-anchor'
import { ApprovalRow, ProgressRow } from './activity/ActivityRows'
import type { DisplayedRow } from './activity/displayed-rows'
import type { RowClock } from './activity/progress-status'
import { useActivityFlyout } from './activity/use-activity-flyout'
import { useActivitySections } from './activity/use-activity-sections'
import { useDisplayedRows } from './activity/use-displayed-rows'
import { useClockNow, useReadDeadlineSeconds } from './query-review-support'

const FLYOUT =
  'fixed bottom-8 z-40 flex max-h-lookup-dialog w-toast max-w-viewport-cap flex-col overflow-hidden rounded-overlay border border-light-stroke-flyout bg-light-surface-container-high text-body text-light-on-surface shadow-light-flyout motion-safe:animate-panel-in motion-safe:window-blurred:animate-panel-in-paused dark:border-dark-stroke-flyout dark:bg-dark-surface-container-high dark:text-dark-on-surface dark:shadow-dark-flyout'

const MUTED_TEXT = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

const HEADING_ID = 'assistant-activity-heading'

function FlyoutHeader({ headingRef }: { headingRef: RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="flex h-command-bar shrink-0 items-center gap-2 pr-1.5 pl-3.5">
      <ListChecks size={16} className={ASSISTANT_ACCENT_ICON} aria-hidden />
      <h2 ref={headingRef} id={HEADING_ID} tabIndex={-1} className="font-semibold outline-none">
        Assistant activity
      </h2>
      <span className={joinClassNames(['flex-1 truncate text-meta', MUTED_TEXT])}>
        All connections
      </span>
      <IconButton aria-label="Close assistant activity" onClick={closeActivityToTrigger}>
        <X size={16} />
      </IconButton>
    </div>
  )
}

function SectionHeading({ title, count }: { title: string; count: number }) {
  return (
    <h3
      className={joinClassNames([
        'flex items-center gap-1.5 px-3 pt-2.5 pb-1 text-meta font-semibold',
        MUTED_TEXT,
      ])}
    >
      {title}
      <span className="font-normal">{count}</span>
    </h3>
  )
}

function FeedNotice({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-4" data-testid="ai-activity-notice">
      <span>{message}</span>
      {hint && <span className={ASSISTANT_SUBTLE_TEXT}>{hint}</span>}
    </div>
  )
}

function FeedError() {
  const error = useAssistantStore((state) => state.activityFeed.error)
  if (!error) return null
  return (
    <div className="px-2 pt-2">
      <InfoBar
        severity="error"
        message={error}
        actions={
          <>
            <Button size="sm" onClick={() => void loadActivity()}>
              Retry
            </Button>
            <Button size="sm" onClick={dismissActivityError}>
              Dismiss
            </Button>
          </>
        }
      />
    </div>
  )
}

interface FlyoutRows {
  needsYou: DisplayedRow<ApprovalItem>[]
  inProgress: DisplayedRow<ProgressItem>[]
}

function EmptyFeed() {
  const loaded = useAssistantStore((state) => state.activityFeed.loaded)
  if (!loaded) return <FeedNotice message="Checking activity…" />
  return (
    <FeedNotice
      message="No assistant work is waiting or running."
      hint="Approvals and running queries from every connection appear here."
    />
  )
}

interface ActivitySectionProps<TItem extends ActivityItem> {
  title: string
  latest: TItem[]
  rows: DisplayedRow<TItem>[]
  renderRow: (row: DisplayedRow<TItem>) => ReactNode
}

function ActivitySection<TItem extends ActivityItem>({
  title,
  latest,
  rows,
  renderRow,
}: ActivitySectionProps<TItem>) {
  if (rows.length === 0) return null
  return (
    <section aria-label={title}>
      <SectionHeading title={title} count={latest.length} />
      {rows.map(renderRow)}
    </section>
  )
}

function hasNoRows(rows: FlyoutRows): boolean {
  return rows.needsYou.length === 0 && rows.inProgress.length === 0
}

function ActivityList({ frozen }: { frozen: boolean }) {
  const sections = useActivitySections()
  const clock: RowClock = { now: useClockNow(true), deadlineSeconds: useReadDeadlineSeconds() }
  const rows: FlyoutRows = {
    needsYou: useDisplayedRows(sections.needsYou, frozen),
    inProgress: useDisplayedRows(sections.inProgress, frozen),
  }
  return (
    <div
      className={joinClassNames([
        'flex min-h-0 flex-col overflow-y-auto border-t border-light-stroke-divider px-1 pb-1 dark:border-dark-stroke-divider',
        SCROLLBAR,
      ])}
      data-testid="ai-activity-list"
    >
      <FeedError />
      {hasNoRows(rows) && <EmptyFeed />}
      <ActivitySection
        title="Needs you"
        latest={sections.needsYou}
        rows={rows.needsYou}
        renderRow={(row) => (
          <ApprovalRow key={row.item.key} row={row} showsConnection={sections.spansConnections} />
        )}
      />
      <ActivitySection
        title="In progress"
        latest={sections.inProgress}
        rows={rows.inProgress}
        renderRow={(row) => (
          <ProgressRow
            key={row.item.key}
            row={row}
            showsConnection={sections.spansConnections}
            clock={clock}
          />
        )}
      />
    </div>
  )
}

function ActivityFlyout() {
  const panelRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const rightInset = useTriggerRightInset()
  const flyout = useActivityFlyout({ panelRef: panelRef, headingRef: headingRef })
  return (
    <section
      ref={panelRef}
      id={ACTIVITY_FLYOUT_ID}
      aria-labelledby={HEADING_ID}
      className={FLYOUT}
      style={{ right: rightInset }}
      data-testid="ai-activity-panel"
      {...flyout.handlers}
    >
      <FlyoutHeader headingRef={headingRef} />
      <ActivityList frozen={flyout.frozen} />
    </section>
  )
}

export function AssistantActivity() {
  const isOpen = useAssistantStore((state) => state.pane.activityOpen)
  if (!isOpen) return null
  return <ActivityFlyout />
}
