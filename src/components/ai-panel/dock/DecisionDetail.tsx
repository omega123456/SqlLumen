import { useContext, useRef } from 'react'
import type { ApprovalDecision, ApprovalSnapshot, ReadExtension } from '../../../lib/ai-commands'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_QUIET } from '../../../lib/class-names-assistant'
import { formatTimeLimit } from '../../../lib/elapsed-time'
import { answerApproval } from '../../../stores/ai-store/activity'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { Button } from '../../common/Button'
import type { ReviewEntry } from '../chat-timeline'
import { approveOnceLabel, statementOf } from '../query-review-support'
import { BoundValues, CopySqlButton, SqlText } from '../SqlParts'
import { DockFocusContext } from './dock-focus'
import { readTarget } from './read-target'

export type DecisionLayout = 'card' | 'list'

const DETAIL_GAPS: Record<DecisionLayout, string> = {
  card: 'flex flex-col gap-2.5',
  list: 'flex flex-col gap-2',
}

const SQL_HEIGHTS: Record<DecisionLayout, string> = {
  card: 'max-h-60 min-w-0 flex-1',
  list: 'max-h-45 min-w-0 flex-1',
}

function useSingleAnswer(approval: ApprovalSnapshot) {
  const hasAnswered = useRef(false)
  return async (decision: ApprovalDecision) => {
    if (hasAnswered.current) return
    hasAnswered.current = true
    hasAnswered.current = await answerApproval({ approval: approval, decision: decision })
  }
}

function DecisionError({ call }: { call: string }) {
  const error = useAssistantStore((state) => state.activityFeed.rowErrors[call])
  if (!error) return null
  return (
    <p className="text-row wrap-anywhere text-light-error dark:text-dark-error" role="alert">
      {error}
    </p>
  )
}

function DecisionActions({ approval, target }: { approval: ApprovalSnapshot; target: string }) {
  const answer = useSingleAnswer(approval)
  const approveLabel = approveOnceLabel(approval)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="accent"
        size="sm"
        aria-label={`${approveLabel}: ${target}`}
        onClick={() => void answer('approve')}
        data-testid="ai-approve-once"
      >
        {approveLabel}
      </Button>
      <Button
        variant="subtle"
        size="sm"
        aria-label={`Reject: ${target}`}
        onClick={() => void answer('reject')}
        data-testid="ai-reject"
      >
        Reject
      </Button>
      <span className={joinClassNames(['ml-auto text-meta tabular-nums', ASSISTANT_QUIET])}>
        {approval.request.limits}
      </span>
    </div>
  )
}

function ExtensionReason({ extension }: { extension: ReadExtension }) {
  const timedOutAfter = formatTimeLimit(extension.timedOutAfterSeconds)
  return (
    <p className={joinClassNames(['text-row wrap-anywhere', ASSISTANT_QUIET])}>
      It stopped after {timedOutAfter}. {extension.reason.trim()}
    </p>
  )
}

export interface DecisionDetailProps {
  read: ReviewEntry
  layout: DecisionLayout
}

export function DecisionDetail({ read, layout }: DecisionDetailProps) {
  const returnFocusRef = useContext(DockFocusContext)
  const { approval, operation } = read
  if (!approval) return null
  const statement = statementOf(read)
  const { extension, identity } = approval.request
  return (
    <div ref={returnFocusRef} className={DETAIL_GAPS[layout]} data-testid="ai-decision">
      {extension && <ExtensionReason extension={extension} />}
      <div className="flex items-start gap-1">
        <SqlText statement={statement} className={SQL_HEIGHTS[layout]} />
        {layout === 'list' && <CopySqlButton statement={statement} />}
      </div>
      <BoundValues approval={approval} operation={operation} />
      <DecisionError call={identity.call} />
      <DecisionActions approval={approval} target={readTarget(read)} />
    </div>
  )
}
