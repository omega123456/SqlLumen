import { useContext, useState } from 'react'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import {
  ASSISTANT_DIVIDER,
  ASSISTANT_HOVER,
  ASSISTANT_QUIET,
  ASSISTANT_STRONG,
} from '../../../lib/class-names-assistant'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { Button } from '../../common/Button'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import type { ReviewEntry } from '../chat-timeline'
import { useClockNow } from '../query-review-support'
import { needsApproval, queryMetricsText, queryStatus } from '../query-status'
import { ReadSql } from '../SqlParts'
import { DecisionIcon } from './DecisionCard'
import { DecisionDetail } from './DecisionDetail'
import { DockFocusContext } from './dock-focus'
import type { DockWork } from './dock-model'
import { readTarget } from './read-target'
import { SqlToggle } from './SqlToggle'
import { StopControl } from './StopControl'
import { elapsedOfLimit } from './work-progress'

const CARET_SIZE = 12
const NEXT_UP_POSITION = 1

const ITEM_STATE = joinClassNames(['shrink-0 text-meta tabular-nums', ASSISTANT_QUIET])

function RunningState({ work, target }: { work: DockWork; target: string }) {
  const now = useClockNow(true)
  const isRunning = work.operation.state.state === 'running'
  return (
    <span className={joinClassNames(['flex items-center gap-2', ITEM_STATE])}>
      <StatusSpinner />
      {isRunning && <span role="timer">{elapsedOfLimit(work, now)}</span>}
      <StopControl work={work} target={target} size="compact" />
    </span>
  )
}

function queuedText(position: number): string {
  return position === NEXT_UP_POSITION ? 'approved, runs next' : 'approved, waits its turn'
}

function DecidedState({ read, target }: { read: ReviewEntry; target: string }) {
  const { finished, operation } = read
  if (finished) {
    const metrics = queryMetricsText(finished.metrics, null)
    const isCompleted = finished.terminal.terminal === 'completed'
    return <span className={ITEM_STATE}>{isCompleted ? metrics : queryStatus(read)}</span>
  }
  if (!operation) return null
  const { state } = operation
  if (state.state === 'queued') {
    return <span className={ITEM_STATE}>{queuedText(state.position)}</span>
  }
  const work: DockWork = {
    kind: 'read',
    key: read.key,
    operation: operation,
    since: read.stateSince,
  }
  return <RunningState work={work} target={target} />
}

interface DecisionItemProps {
  read: ReviewEntry
  number: number
}

function ItemNumber({ number }: { number: number }) {
  return (
    <span
      className={joinClassNames([
        'w-4 shrink-0 text-center text-meta tabular-nums',
        ASSISTANT_QUIET,
      ])}
    >
      {number}
    </span>
  )
}

function DecidedItem({ read, number }: DecisionItemProps) {
  const [isSqlOpen, setIsSqlOpen] = useState(false)
  const target = readTarget(read)
  return (
    <>
      <div className="flex h-8 items-center gap-2 px-4">
        <ItemNumber number={number} />
        <SqlToggle
          label={`Read ${number}: ${target}`}
          isOpen={isSqlOpen}
          onToggle={() => setIsSqlOpen(!isSqlOpen)}
        >
          <span className={joinClassNames(['min-w-0 truncate text-row', ASSISTANT_QUIET])}>
            {target}
          </span>
        </SqlToggle>
        <DecidedState read={read} target={target} />
      </div>
      {isSqlOpen && (
        <div className="pr-4 pb-3 pl-10">
          <ReadSql source={read} sqlClassName="max-h-45" />
        </div>
      )}
    </>
  )
}

const TARGET_WEIGHTS: Record<'open' | 'closed', string> = { open: 'font-semibold', closed: '' }

interface WaitingItemProps extends DecisionItemProps {
  isOpen: boolean
  onOpen: () => void
}

function WaitingItem({ read, number, isOpen, onOpen }: WaitingItemProps) {
  const returnFocusRef = useContext(DockFocusContext)
  const target = readTarget(read)
  const Caret = isOpen ? CaretDownIcon : CaretRightIcon
  return (
    <>
      <Button
        ref={returnFocusRef}
        variant="bare"
        aria-expanded={isOpen}
        aria-label={`Read ${number}: ${target}`}
        data-dock-focus-target={isOpen || undefined}
        onClick={onOpen}
        data-testid="ai-decision-row"
        className={joinClassNames([
          'flex h-8 cursor-pointer items-center gap-2 px-4 text-left',
          ASSISTANT_HOVER,
          FOCUS_RING,
        ])}
      >
        <ItemNumber number={number} />
        <span
          className={joinClassNames([
            'min-w-0 flex-1 truncate text-row',
            TARGET_WEIGHTS[isOpen ? 'open' : 'closed'],
            ASSISTANT_STRONG,
          ])}
          title={target}
        >
          {target}
        </span>
        <span className={joinClassNames(['flex w-3 shrink-0 justify-center', ASSISTANT_QUIET])}>
          <Caret size={CARET_SIZE} aria-hidden />
        </span>
      </Button>
      {isOpen && (
        <div className="pr-4 pb-3 pl-10">
          <DecisionDetail read={read} layout="list" />
        </div>
      )}
    </>
  )
}

function waitingTitle(count: number): string {
  return count === 1 ? '1 read needs you' : `${count} reads need you`
}

export function DecisionList({ reads }: { reads: ReviewEntry[] }) {
  const [chosenKey, setChosenKey] = useState<string | null>(null)
  const waiting = reads.filter(needsApproval)
  const openRead = waiting.find((read) => read.key === chosenKey) ?? waiting[0]
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-4 pt-3 pb-1.5">
        <DecisionIcon />
        <strong className={joinClassNames(['flex-1 text-body font-semibold', ASSISTANT_STRONG])}>
          {waitingTitle(waiting.length)}
        </strong>
        <span className={joinClassNames(['text-meta tabular-nums', ASSISTANT_QUIET])}>
          {reads.length - waiting.length} of {reads.length} decided
        </span>
      </div>
      <ol className="flex flex-col">
        {reads.map((read, index) => (
          <li
            key={read.key}
            className={joinClassNames(['flex flex-col border-t', ASSISTANT_DIVIDER])}
          >
            {!needsApproval(read) && <DecidedItem read={read} number={index + 1} />}
            {needsApproval(read) && (
              <WaitingItem
                read={read}
                number={index + 1}
                isOpen={read === openRead}
                onOpen={() => setChosenKey(read.key)}
              />
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
