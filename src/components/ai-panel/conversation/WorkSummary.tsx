import { useCallback, useEffect, useRef, useState } from 'react'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_INLINE_BUTTON,
  ASSISTANT_QUIET,
  QUERY_TONE_CLASSES,
} from '../../../lib/class-names-assistant'
import { Button } from '../../common/Button'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import type { ConversationTurn } from './conversation-turns'
import { StepList } from './StepList'
import {
  finishAnnouncement,
  finishedSummary,
  isPausedForDecision,
  workingSummary,
  type TurnSummary,
} from './turn-summary'
import type { TurnDisclosure } from './use-turn-disclosure'

const CARET_SIZE = 12

export type LiveStatusListener = (status: HTMLElement | null) => void

function useFinishedAnnouncement(isWorking: boolean, message: string): string {
  const [announcement, setAnnouncement] = useState({ seenWorking: isWorking, text: '' })
  const seenWorking = announcement.seenWorking || isWorking
  const canAnnounce = seenWorking && !isWorking
  const text = canAnnounce ? announcement.text || message : ''
  const changed = seenWorking !== announcement.seenWorking || text !== announcement.text
  if (changed) setAnnouncement({ seenWorking: seenWorking, text: text })
  return text
}

function useReturnFocusOnClose() {
  const summaryRef = useRef<HTMLButtonElement>(null)
  const bodyRef = useCallback((body: HTMLDivElement | null) => {
    if (!body) return
    // React runs the ref cleanup before it removes the focused element from the DOM.
    return () => {
      if (body.contains(document.activeElement)) summaryRef.current?.focus()
    }
  }, [])
  return { summaryRef: summaryRef, bodyRef: bodyRef }
}

function SummaryText({ summary }: { summary: TurnSummary }) {
  return (
    <>
      <span className="truncate">{summary.text}</span>
      {summary.failures && (
        <span className={joinClassNames(['shrink-0', QUERY_TONE_CLASSES.warning])}>
          {' '}
          · {summary.failures}
        </span>
      )}
    </>
  )
}

function SummaryCaret({ isOpen }: { isOpen: boolean }) {
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon
  return <Caret size={CARET_SIZE} className="shrink-0" aria-hidden />
}

export interface WorkSummaryProps {
  turn: ConversationTurn
  isWorking: boolean
  disclosure: TurnDisclosure
  onLiveStatus?: LiveStatusListener
}

export function WorkSummary({ turn, isWorking, disclosure, onLiveStatus }: WorkSummaryProps) {
  const { summaryRef, bodyRef } = useReturnFocusOnClose()
  const announcement = useFinishedAnnouncement(isWorking, finishAnnouncement(turn))
  const hasRows = turn.rows.length > 0
  const summary = isWorking ? workingSummary(turn) : finishedSummary(turn)
  const showsSpinner = isWorking && !isPausedForDecision(turn)
  const showsRows = hasRows && disclosure.isOpen

  useEffect(() => {
    if (isWorking) onLiveStatus?.(summaryRef.current)
  }, [isWorking, onLiveStatus, summaryRef])

  return (
    <div className="flex flex-col gap-0.5" data-testid="ai-steps-group">
      <Button
        ref={summaryRef}
        variant="bare"
        aria-expanded={hasRows ? disclosure.isOpen : undefined}
        aria-live="off"
        onClick={disclosure.toggle}
        data-testid="ai-steps-toggle"
        className={joinClassNames([
          ASSISTANT_INLINE_BUTTON,
          '-ml-1.5 max-w-full self-start text-row tabular-nums',
          ASSISTANT_QUIET,
        ])}
      >
        {showsSpinner && <StatusSpinner />}
        <SummaryText summary={summary} />
        {hasRows && <SummaryCaret isOpen={disclosure.isOpen} />}
      </Button>
      {showsRows && (
        <div ref={bodyRef}>
          <StepList rows={turn.rows} disclosure={disclosure} isWorking={isWorking} />
        </div>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  )
}

export function StepFreeSummary({ turn }: { turn: ConversationTurn }) {
  return (
    <p
      className={joinClassNames(['flex h-7 items-center gap-1.5 text-row', ASSISTANT_QUIET])}
      data-testid="ai-step-free-summary"
    >
      <SummaryText summary={finishedSummary(turn)} />
    </p>
  )
}
