import type { MeterTone } from './context-meter-model'

const RING_SIZE = 16
const RING_CENTRE = 8
const RING_RADIUS = 6.5
const RING_STROKE = 2
const RING_PATH_LENGTH = 100
const FULL_FRACTION = 1

const ARC_TONE_CLASSES: Record<MeterTone, string> = {
  quiet: 'stroke-light-primary dark:stroke-dark-primary',
  warning: 'stroke-light-warning dark:stroke-dark-warning',
  error: 'stroke-light-error dark:stroke-dark-error',
}

export interface ContextMeterRingProps {
  fraction: number | null
  tone: MeterTone
}

export function ContextMeterRing({ fraction, tone }: ContextMeterRingProps) {
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      width={RING_SIZE}
      height={RING_SIZE}
      className="shrink-0 -rotate-90"
    >
      <circle
        cx={RING_CENTRE}
        cy={RING_CENTRE}
        r={RING_RADIUS}
        fill="none"
        strokeWidth={RING_STROKE}
        className="stroke-light-on-surface-variant-a25 dark:stroke-dark-on-surface-variant-a25"
      />
      {fraction !== null && (
        <circle
          cx={RING_CENTRE}
          cy={RING_CENTRE}
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          pathLength={RING_PATH_LENGTH}
          strokeDasharray={`${Math.min(fraction, FULL_FRACTION) * RING_PATH_LENGTH} ${RING_PATH_LENGTH}`}
          className={ARC_TONE_CLASSES[tone]}
          data-testid="ai-context-meter-arc"
        />
      )}
    </svg>
  )
}
