import { memo, type ReactNode } from 'react'
import { ASSISTANT_DETAIL_TEXT } from '../../../lib/class-names-assistant'
import type { FinishedOperation } from '../../../stores/ai-store/sessions'
import type { ReviewEntry } from '../chat-timeline'
import { terminalLabel } from '../query-review-support'
import { needsApproval } from '../query-status'
import { ReadSql } from '../SqlParts'
import {
  callDescription,
  memoryWriteDetails,
  toolIcon,
  type EvidenceItem,
} from '../tool-evidence-model'
import type { CallRow } from './conversation-turns'
import { MemoryDetails, RowDetails } from './InfoRow'
import { RowFrame, type RowToggle } from './RowFrame'
import { stepStatus } from './step-status'

function UnsuccessfulOutcome({ finished }: { finished: FinishedOperation }) {
  const isCompleted = finished.terminal.terminal === 'completed'
  if (isCompleted) return null
  return (
    <p className={ASSISTANT_DETAIL_TEXT}>
      {terminalLabel(finished.terminal, finished.operation.details)}
    </p>
  )
}

function QueryDetails({ review }: { review: ReviewEntry }) {
  const { finished } = review
  return (
    <div
      className="mt-1 mb-2 rounded-card bg-light-surface-container-lowest py-2.5 pr-1.5 pl-3 dark:bg-dark-surface-container-lowest"
      data-testid="ai-query-step-sql"
    >
      <ReadSql source={review} note={finished && <UnsuccessfulOutcome finished={finished} />} />
    </div>
  )
}

function failureMessage(item: EvidenceItem): string | null {
  return item.state === 'completed' ? null : item.message
}

function callDetails({ item, review }: CallRow): ReactNode {
  const isDecidedRead = review !== null && !needsApproval(review)
  if (isDecidedRead) return <QueryDetails review={review} />
  const memory = memoryWriteDetails(item)
  if (memory) return <MemoryDetails details={memory} />
  const message = failureMessage(item)
  if (!message) return null
  return (
    <RowDetails>
      <p className={ASSISTANT_DETAIL_TEXT}>{message}</p>
    </RowDetails>
  )
}

export interface StepRowProps {
  row: CallRow
  toggle: RowToggle
}

export const StepRow = memo(function StepRow({ row, toggle }: StepRowProps) {
  return (
    <li className="flex flex-col" data-testid="ai-tool-evidence" data-state={row.item.state}>
      <RowFrame
        icon={toolIcon(row.item.tool)}
        description={callDescription(row.item)}
        status={stepStatus(row)}
        details={callDetails(row)}
        toggle={toggle}
      />
    </li>
  )
})
