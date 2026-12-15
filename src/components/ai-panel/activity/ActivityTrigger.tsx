import { Fragment, type ReactNode } from 'react'
import { Hourglass, ListChecks, WarningCircle } from '@phosphor-icons/react'
import { COUNT_BADGE, joinClassNames } from '../../../lib/class-names'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { openActivity, setActivityOpen } from '../../../stores/ai-store/activity'
import { activityCounts, type ActivityCounts } from '../../../stores/ai-store/activity-sections'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import { ACTIVITY_FLYOUT_ID, ACTIVITY_TRIGGER_ID } from './activity-anchor'
import { useActivitySections } from './use-activity-sections'

const TRIGGER =
  'flex h-status-bar shrink-0 cursor-pointer items-center gap-1.5 rounded-control px-1.5 text-size-caption whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant'

type TriggerFill = 'open' | 'closed'

const TRIGGER_FILL: Record<TriggerFill, string> = {
  open: 'bg-light-fill-subtle-hover dark:bg-dark-fill-subtle-hover',
  closed: 'bg-transparent hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
}

const PART = 'flex items-center gap-1.5'
const PART_SEPARATOR = '·'
const SUMMARY_SEPARATOR = ', '
const IDLE_LABEL = 'No activity'
const STATUS_ICON_SIZE = 12

interface TriggerPart {
  countKey: keyof ActivityCounts
  label: string
  render: (count: number) => ReactNode
}

function IconPart({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <>
      {icon}
      <span>{text}</span>
    </>
  )
}

function NeedsApprovalPart({ count }: { count: number }) {
  return (
    <>
      <span className={joinClassNames([COUNT_BADGE, 'px-1'])}>{count}</span>
      <span className="font-semibold text-light-primary dark:text-dark-primary">
        needs approval
      </span>
    </>
  )
}

const TRIGGER_PARTS: ReadonlyArray<TriggerPart> = [
  {
    countKey: 'needsApproval',
    label: 'needs approval',
    render: (count) => <NeedsApprovalPart count={count} />,
  },
  {
    countKey: 'stopFailed',
    label: 'stop failed',
    render: (count) => (
      <IconPart
        icon={
          <WarningCircle
            size={STATUS_ICON_SIZE}
            className="text-light-warning dark:text-dark-warning"
            aria-hidden
          />
        }
        text={`${count} stop failed`}
      />
    ),
  },
  {
    countKey: 'running',
    label: 'running',
    render: (count) => <IconPart icon={<StatusSpinner />} text={`${count} running`} />,
  },
  {
    countKey: 'queued',
    label: 'queued',
    render: (count) => (
      <IconPart icon={<Hourglass size={STATUS_ICON_SIZE} aria-hidden />} text={`${count} queued`} />
    ),
  },
]

function visibleParts(counts: ActivityCounts): ReadonlyArray<TriggerPart> {
  return TRIGGER_PARTS.filter((part) => counts[part.countKey] > 0)
}

function summaryOf(counts: ActivityCounts): string {
  const parts = visibleParts(counts)
  if (parts.length === 0) return IDLE_LABEL
  return parts.map((part) => `${counts[part.countKey]} ${part.label}`).join(SUMMARY_SEPARATOR)
}

function TriggerContent({ counts }: { counts: ActivityCounts }) {
  const parts = visibleParts(counts)
  if (parts.length === 0) {
    return (
      <span className={PART}>
        <IconPart icon={<ListChecks size={STATUS_ICON_SIZE} aria-hidden />} text={IDLE_LABEL} />
      </span>
    )
  }
  return parts.map((part, index) => (
    <Fragment key={part.countKey}>
      {index > 0 && <span aria-hidden>{PART_SEPARATOR}</span>}
      <span className={PART}>{part.render(counts[part.countKey])}</span>
    </Fragment>
  ))
}

function toggleActivity(isOpen: boolean): void {
  if (isOpen) {
    setActivityOpen(false)
    return
  }
  void openActivity()
}

export function AssistantActivityStatusEntry() {
  const counts = activityCounts(useActivitySections())
  const isOpen = useAssistantStore((state) => state.pane.activityOpen)
  const summary = summaryOf(counts)
  const fill: TriggerFill = isOpen ? 'open' : 'closed'
  return (
    <>
      <Button
        variant="bare"
        id={ACTIVITY_TRIGGER_ID}
        className={joinClassNames([TRIGGER, TRIGGER_FILL[fill], FOCUS_RING])}
        aria-label={`Assistant activity: ${summary}`}
        aria-expanded={isOpen}
        aria-controls={ACTIVITY_FLYOUT_ID}
        onClick={() => toggleActivity(isOpen)}
        data-testid="status-bar-assistant-activity"
      >
        <TriggerContent counts={counts} />
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {summary}
      </span>
    </>
  )
}
