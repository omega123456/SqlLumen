import { Fragment, memo, useCallback, useRef, useState } from 'react'
import { CaretDown, CaretRight } from '@phosphor-icons/react'
import { Button } from '../common/Button'
import { StatusSpinner } from '../layout/status-bar/StatusIndicators'
import { FOCUS_RING } from '../../lib/focus-ring'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import {
  ASSISTANT_SUBTLE_TEXT,
  ASSISTANT_TEXT_TOGGLE,
  QUERY_TONE_CLASSES,
} from '../../lib/class-names-assistant'
import { setStepGroupPreference, useAssistantStore } from '../../stores/ai-store/sessions'
import {
  showsAllSql,
  withAllSqlToggled,
  withToggledSql,
} from '../../stores/ai-store/step-group-preferences'
import { QueryReview } from './QueryReview'
import { QueryStepRow, type SqlDisclosure } from './QueryStepRow'
import type { QuerySummary } from './query-step-summary'
import { StepGroupFocusContext } from './step-group-focus'
import { StreamingCursor } from './StreamingCursor'
import { HookNotice, ToolEvidence } from './ToolEvidence'
import {
  reviewCallId,
  stepGroupSummary,
  type ReviewEntry,
  type StepGroupEntry,
  type StepRound,
} from './step-groups'
import type { EvidenceItem } from './tool-evidence-model'
import { useFollowStreamingContent } from './use-follow-streaming-content'
import { hasVisibleThinking } from './visible-thinking'

const MIN_QUERIES_FOR_ALL_SQL = 2

function useStepGroupBody(followsStream: boolean) {
  const headerRef = useRef<HTMLButtonElement>(null)
  const { scrollRef, contentRef } = useFollowStreamingContent(followsStream)
  const attachBody = useCallback(
    (body: HTMLDivElement | null) => {
      // React clears the ref before removing the focused element from the DOM.
      const removingFocusedBody =
        body === null && scrollRef.current?.contains(document.activeElement)
      if (removingFocusedBody) headerRef.current?.focus()
      scrollRef(body)
    },
    [scrollRef]
  )
  const focusHeader = useCallback(() => headerRef.current?.focus(), [])
  return {
    headerRef: headerRef,
    focusHeader: focusHeader,
    attachBody: attachBody,
    contentRef: contentRef,
  }
}

function useFinishedAnnouncement(live: boolean, message: string): string {
  const [announcement, setAnnouncement] = useState({ seenLive: live, text: '' })
  const seenLive = announcement.seenLive || live
  const canAnnounce = seenLive && !live
  const text = canAnnounce ? announcement.text || message : announcement.text
  const changed = seenLive !== announcement.seenLive || text !== announcement.text
  if (changed) setAnnouncement({ seenLive: seenLive, text: text })
  return text
}

function HeaderIcon({ live, expanded }: { live: boolean; expanded: boolean }) {
  if (live) return <StatusSpinner />
  const Caret = expanded ? CaretDown : CaretRight
  return <Caret size={12} aria-hidden="true" />
}

type Summary = ReturnType<typeof stepGroupSummary>

function QuerySummaryLine({ queries }: { queries: QuerySummary }) {
  return (
    <span className={ASSISTANT_SUBTLE_TEXT}>
      {queries.heading}:{' '}
      {queries.clauses.map((clause, index) => (
        <Fragment key={clause.status}>
          {index > 0 && ', '}
          <span className={QUERY_TONE_CLASSES[clause.tone]}>{clause.text}</span>
        </Fragment>
      ))}
    </span>
  )
}

function StepHeaderText({ summary }: { summary: Summary }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-meta font-semibold wrap-anywhere text-light-on-surface dark:text-dark-on-surface">
        {summary.title}
        {summary.calls && (
          <span className="font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {summary.calls}
          </span>
        )}
        {summary.failed && (
          <span className="font-normal text-light-warning dark:text-dark-warning">
            {summary.failed}
          </span>
        )}
      </span>
      {summary.queries && <QuerySummaryLine queries={summary.queries} />}
      {summary.counts && <span className={ASSISTANT_SUBTLE_TEXT}>{summary.counts}</span>}
    </span>
  )
}

interface SqlDisclosures {
  openSql: string[]
  toggleSql: (callId: string) => void
}

interface CallRowProps {
  call: EvidenceItem
  group: StepGroupEntry
  sql: SqlDisclosures
}

function pinnedReview(group: StepGroupEntry, callId: string): ReviewEntry | undefined {
  return group.pinned.find((review) => reviewCallId(review) === callId)
}

function sqlDisclosure(sql: SqlDisclosures, callId: string): SqlDisclosure {
  return { open: sql.openSql.includes(callId), onToggle: () => sql.toggleSql(callId) }
}

function CallRow({ call, group, sql }: CallRowProps) {
  const finished = group.queries[call.callId]
  if (finished) {
    return <QueryStepRow item={call} review={finished} sql={sqlDisclosure(sql, call.callId)} />
  }
  const pinned = pinnedReview(group, call.callId)
  if (pinned) return <QueryStepRow item={call} review={pinned} sql={null} />
  return <ToolEvidence item={call} />
}

interface StepRoundRowsProps {
  round: StepRound
  group: StepGroupEntry
  showsThinking: boolean
  streamsThinking: boolean
  sql: SqlDisclosures
}

function StepRoundRows({ round, group, showsThinking, streamsThinking, sql }: StepRoundRowsProps) {
  const hasInterimText = round.interimText !== ''
  const hasThinking = showsThinking && hasVisibleThinking(round.thinking)
  const hasSteps = round.calls.length > 0 || round.notices.length > 0
  const hasRows = hasInterimText || hasThinking || hasSteps
  if (!hasRows) return null
  return (
    <div className="flex flex-col gap-2">
      {hasInterimText && <p className="text-body wrap-anywhere">{round.interimText}</p>}
      {hasThinking && (
        <p className={joinClassNames([ASSISTANT_SUBTLE_TEXT, 'whitespace-pre-wrap opacity-80'])}>
          {round.thinking}
          {streamsThinking && <StreamingCursor />}
        </p>
      )}
      {round.calls.map((call) => (
        <CallRow key={call.callId} call={call} group={group} sql={sql} />
      ))}
      {round.notices.map((notice) => (
        <HookNotice key={notice.key} text={notice.text} />
      ))}
    </div>
  )
}

interface ReasoningToggleProps {
  expanded: boolean
  onToggle: () => void
}

function ReasoningToggle({ expanded, onToggle }: ReasoningToggleProps) {
  return (
    <Button
      variant="bare"
      aria-expanded={expanded}
      onClick={onToggle}
      className={ASSISTANT_TEXT_TOGGLE}
    >
      {expanded ? 'Hide reasoning' : 'Show reasoning'}
    </Button>
  )
}

interface AllSqlToggleProps {
  expanded: boolean
  queryCount: number
  onToggle: () => void
}

function AllSqlToggle({ expanded, queryCount, onToggle }: AllSqlToggleProps) {
  return (
    <Button
      variant="bare"
      aria-expanded={expanded}
      onClick={onToggle}
      className={ASSISTANT_TEXT_TOGGLE}
    >
      {expanded ? 'Hide all SQL' : `Show all SQL (${queryCount})`}
    </Button>
  )
}

const NO_OPEN_SQL: string[] = []

function useGroupDisclosure({ key, live, queries }: StepGroupEntry, chatId: string) {
  const preference = useAssistantStore((state) => state.stepGroups[chatId]?.[key])
  const expanded = preference?.open ?? live
  const showReasoning = preference?.showReasoning ?? false
  const openSql = preference?.openSql ?? NO_OPEN_SQL
  const queryIds = Object.keys(queries)
  const setOpenSql = (next: string[]) => setStepGroupPreference(chatId, key, { openSql: next })
  return {
    expanded: expanded,
    showReasoning: showReasoning,
    openSql: openSql,
    allSqlOpen: showsAllSql(openSql, queryIds),
    toggle: () => setStepGroupPreference(chatId, key, { open: !expanded }),
    toggleReasoning: () => setStepGroupPreference(chatId, key, { showReasoning: !showReasoning }),
    toggleSql: (callId: string) => setOpenSql(withToggledSql(openSql, callId)),
    toggleAllSql: () => setOpenSql(withAllSqlToggled(openSql, queryIds)),
  }
}

interface StepsGroupProps {
  chatId: string
  group: StepGroupEntry
}

interface GroupBodyProps {
  group: StepGroupEntry
  disclosure: ReturnType<typeof useGroupDisclosure>
  attachBody: ReturnType<typeof useStepGroupBody>['attachBody']
  contentRef: ReturnType<typeof useStepGroupBody>['contentRef']
}

function offersReasoning({ live, rounds }: StepGroupEntry): boolean {
  if (live) return false
  return rounds.some((round) => hasVisibleThinking(round.thinking))
}

function GroupToggles({ group, disclosure }: Pick<GroupBodyProps, 'group' | 'disclosure'>) {
  const queryCount = Object.keys(group.queries).length
  const showsReasoningToggle = offersReasoning(group)
  const showsAllSqlToggle = queryCount >= MIN_QUERIES_FOR_ALL_SQL
  const hasToggles = showsReasoningToggle || showsAllSqlToggle
  if (!hasToggles) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {showsReasoningToggle && (
        <ReasoningToggle
          expanded={disclosure.showReasoning}
          onToggle={disclosure.toggleReasoning}
        />
      )}
      {showsAllSqlToggle && (
        <AllSqlToggle
          expanded={disclosure.allSqlOpen}
          queryCount={queryCount}
          onToggle={disclosure.toggleAllSql}
        />
      )}
    </div>
  )
}

function GroupBody({ group, disclosure, attachBody, contentRef }: GroupBodyProps) {
  const { live, rounds, currentRound, streamingThinking } = group
  return (
    <div
      ref={attachBody}
      className={joinClassNames([
        'ml-1.25 border-l border-light-stroke-divider pl-4 dark:border-dark-stroke-divider',
        live ? 'max-h-75 overflow-y-auto' : '',
        live ? SCROLLBAR : '',
      ])}
      aria-live="off"
    >
      <div ref={contentRef} className="flex flex-col gap-2">
        <GroupToggles group={group} disclosure={disclosure} />
        {rounds.map((round) => {
          const isCurrent = round.round === currentRound
          const showsThinking = live ? isCurrent : disclosure.showReasoning
          const streamsThinking = isCurrent && streamingThinking
          return (
            <StepRoundRows
              key={round.calls[0]?.callId ?? round.round}
              round={round}
              group={group}
              showsThinking={showsThinking}
              streamsThinking={streamsThinking}
              sql={disclosure}
            />
          )
        })}
      </div>
    </div>
  )
}

function PinnedReviews({ pinned }: { pinned: ReviewEntry[] }) {
  if (pinned.length === 0) return null
  return (
    <div className="ml-1.25 flex flex-col gap-2 pl-4" data-testid="ai-steps-pinned">
      {pinned.map((review) => (
        <QueryReview
          key={review.key}
          approval={review.approval}
          operation={review.operation}
          finished={review.finished}
          stateSince={review.stateSince}
        />
      ))}
    </div>
  )
}

export const StepsGroup = memo(function StepsGroup({ chatId, group }: StepsGroupProps) {
  const { live } = group
  const disclosure = useGroupDisclosure(group, chatId)
  const { expanded, toggle } = disclosure
  const followsStream = live && expanded
  const { headerRef, focusHeader, attachBody, contentRef } = useStepGroupBody(followsStream)
  const summary = stepGroupSummary(group)
  const announcement = useFinishedAnnouncement(live, summary.announcement)

  return (
    <div className="flex flex-col gap-1" data-testid="ai-steps-group">
      <Button
        ref={headerRef}
        variant="bare"
        aria-expanded={expanded}
        aria-label={summary.name}
        aria-live="off"
        onClick={toggle}
        data-testid="ai-steps-toggle"
        className={joinClassNames([
          '-mx-1 flex min-h-control-sm cursor-pointer items-start gap-1.5 rounded-control px-1 py-1 text-left hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
      >
        <span className="flex h-4.25 w-3 shrink-0 items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <HeaderIcon live={live} expanded={expanded} />
        </span>
        <StepHeaderText summary={summary} />
      </Button>
      <PinnedReviews pinned={group.pinned} />
      {expanded && (
        <StepGroupFocusContext value={focusHeader}>
          <GroupBody
            group={group}
            disclosure={disclosure}
            attachBody={attachBody}
            contentRef={contentRef}
          />
        </StepGroupFocusContext>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </div>
  )
})
