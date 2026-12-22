import { differenceInMilliseconds, secondsToMilliseconds } from 'date-fns'
import { useClockNow } from '../query-review-support'
import { readUnderDeadline, type DockEdgeTone, type DockView, type DockWork } from './dock-model'

const PERCENT = 100

const EDGE_CLASSES: Record<Exclude<DockEdgeTone, 'progress'>, string> = {
  hairline: 'h-px shrink-0 bg-light-stroke-divider dark:bg-dark-stroke-divider',
  attention: 'h-0.5 shrink-0 bg-light-primary dark:bg-dark-primary',
  warning: 'h-0.5 shrink-0 bg-light-warning dark:bg-dark-warning',
  error: 'h-0.5 shrink-0 bg-light-error dark:bg-dark-error',
}

function deadlinePercent({ operation, since }: DockWork, now: number): number {
  const timeLimit = operation.details.timeLimitSeconds ?? null
  if (timeLimit === null) return 0
  const elapsedMs = Math.max(0, differenceInMilliseconds(now, since ?? now))
  return Math.min(PERCENT, (elapsedMs / secondsToMilliseconds(timeLimit)) * PERCENT)
}

function ProgressEdge({ read }: { read: DockWork }) {
  const now = useClockNow(true)
  const percent = deadlinePercent(read, now)
  return (
    <div
      className="h-0.5 shrink-0 bg-light-stroke-divider dark:bg-dark-stroke-divider"
      role="progressbar"
      aria-label="Time until the read times out"
      aria-valuemin={0}
      aria-valuemax={PERCENT}
      aria-valuenow={Math.round(percent)}
    >
      <div
        className="h-full bg-light-primary dark:bg-dark-primary"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export function DockEdge({ view }: { view: DockView }) {
  const read = view.kind === 'work' ? readUnderDeadline(view.work) : undefined
  if (read) return <ProgressEdge read={read} />
  const tone = view.edge === 'progress' ? 'hairline' : view.edge
  return <div className={EDGE_CLASSES[tone]} data-testid="ai-dock-edge" data-tone={tone} />
}
