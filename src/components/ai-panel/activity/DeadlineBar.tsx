import type { DeadlineProgress } from './progress-status'

type BarTone = 'normal' | 'near'

const BAR_FILL: Record<BarTone, string> = {
  normal: 'h-full rounded-track bg-light-primary dark:bg-dark-primary',
  near: 'h-full rounded-track bg-light-warning dark:bg-dark-warning',
}

const PERCENT = 100

export function DeadlineBar({ deadline }: { deadline: DeadlineProgress }) {
  const tone: BarTone = deadline.nearDeadline ? 'near' : 'normal'
  return (
    <div
      className="h-0.5 overflow-hidden rounded-track bg-light-fill-subtle-hover dark:bg-dark-fill-subtle-hover"
      role="progressbar"
      aria-label="Time until the read times out"
      aria-valuemin={0}
      aria-valuemax={PERCENT}
      aria-valuenow={Math.round(deadline.fraction * PERCENT)}
      data-near-deadline={deadline.nearDeadline}
    >
      <div className={BAR_FILL[tone]} style={{ width: `${deadline.fraction * PERCENT}%` }} />
    </div>
  )
}
