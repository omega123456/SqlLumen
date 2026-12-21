import { memo, useCallback, useRef, useState } from 'react'
import { CaretDown, CaretRight } from '@phosphor-icons/react'
import { Button } from '../common/Button'
import { StatusSpinner } from '../layout/status-bar/StatusIndicators'
import { FOCUS_RING } from '../../lib/focus-ring'
import { joinClassNames, SCROLLBAR } from '../../lib/class-names'
import { ASSISTANT_SUBTLE_TEXT } from '../../lib/class-names-assistant'
import { setStepGroupPreference, useAssistantStore } from '../../stores/ai-store/sessions'
import { StepGroupFocusContext } from './step-group-focus'
import { StreamingCursor } from './StreamingCursor'
import { ToolEvidence } from './ToolEvidence'
import { stepGroupSummary, type StepGroupEntry, type StepRound } from './step-groups'
import { useFollowStreamingContent } from './use-follow-streaming-content'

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
      <span className={ASSISTANT_SUBTLE_TEXT}>{summary.counts}</span>
    </span>
  )
}

interface StepRoundRowsProps {
  round: StepRound
  showsThinking: boolean
  streamsThinking: boolean
}

function StepRoundRows({ round, showsThinking, streamsThinking }: StepRoundRowsProps) {
  const hasInterimText = round.interimText !== ''
  const hasThinking = showsThinking && round.thinking !== ''
  const hasRows = hasInterimText || hasThinking || round.calls.length > 0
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
        <ToolEvidence key={call.callId} item={call} />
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
      className={joinClassNames([
        'self-start cursor-pointer rounded-control text-meta font-semibold text-light-primary hover:underline dark:text-dark-primary',
        FOCUS_RING,
      ])}
    >
      {expanded ? 'Hide reasoning' : 'Show reasoning'}
    </Button>
  )
}

function useGroupDisclosure({ key, live }: StepGroupEntry, chatId: string) {
  const preference = useAssistantStore((state) => state.stepGroups[chatId]?.[key])
  const expanded = preference?.open ?? live
  const showReasoning = preference?.showReasoning ?? false
  return {
    expanded: expanded,
    showReasoning: showReasoning,
    toggle: () => setStepGroupPreference(chatId, key, { open: !expanded }),
    toggleReasoning: () => setStepGroupPreference(chatId, key, { showReasoning: !showReasoning }),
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

function GroupBody({ group, disclosure, attachBody, contentRef }: GroupBodyProps) {
  const { live, rounds, currentRound, streamingThinking } = group
  const offersReasoning = !live && rounds.some((round) => round.thinking !== '')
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
        {offersReasoning && (
          <ReasoningToggle
            expanded={disclosure.showReasoning}
            onToggle={disclosure.toggleReasoning}
          />
        )}
        {rounds.map((round) => {
          const isCurrent = round.round === currentRound
          const showsThinking = live ? isCurrent : disclosure.showReasoning
          const streamsThinking = isCurrent && streamingThinking
          return (
            <StepRoundRows
              key={round.calls[0]?.callId ?? round.round}
              round={round}
              showsThinking={showsThinking}
              streamsThinking={streamsThinking}
            />
          )
        })}
      </div>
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
