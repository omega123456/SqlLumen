import { memo } from 'react'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_QUIET } from '../../../lib/class-names-assistant'
import { StatusSpinner } from '../../layout/status-bar/StatusIndicators'
import { MarkdownRenderer } from '../markdown-renderer'
import { StreamingCursor } from '../StreamingCursor'
import { ChatMarker } from './ChatMarker'
import type { ConversationTurn as Turn, TurnAnswer } from './conversation-turns'
import { QuestionBubble } from './QuestionBubble'
import { StepList } from './StepList'
import { PHASE_LABELS } from './turn-summary'
import { useTurnDisclosure, type TurnDisclosure } from './use-turn-disclosure'
import { StepFreeSummary, WorkSummary, type LiveStatusListener } from './WorkSummary'

export interface ConversationTurnProps {
  chatId: string
  turn: Turn
  isActive: boolean
  isCommitted: boolean
  onTriggerDiff?: (sql: string) => void
  onLiveStatus?: LiveStatusListener
}

interface AnswerProps {
  answer: TurnAnswer
  onTriggerDiff?: (sql: string) => void
}

function Answer({ answer, onTriggerDiff }: AnswerProps) {
  const triggerDiff = answer.streaming ? undefined : onTriggerDiff
  return (
    <div
      className="text-body wrap-break-word text-light-on-surface dark:text-dark-on-surface"
      data-testid="ai-message-assistant"
    >
      <MarkdownRenderer
        content={answer.text}
        isStreaming={answer.streaming}
        onTriggerDiff={triggerDiff}
        showDiffButton={triggerDiff !== undefined}
      />
      {answer.streaming && <StreamingCursor />}
    </div>
  )
}

function ClosingWork({ turn }: { turn: Turn }) {
  const phase = turn.waiting?.phase
  if (!phase) return null
  return (
    <p
      className={joinClassNames(['flex items-center gap-1.5 text-row', ASSISTANT_QUIET])}
      data-testid="ai-turn-waiting"
    >
      <StatusSpinner />
      {PHASE_LABELS[phase]}
    </p>
  )
}

interface TurnWorkProps {
  turn: Turn
  isWorking: boolean
  disclosure: TurnDisclosure
  onLiveStatus?: LiveStatusListener
}

function TurnWork(props: TurnWorkProps) {
  const { turn, isWorking } = props
  const showsWork = isWorking || turn.rows.length > 0
  if (showsWork) return <WorkSummary {...props} />
  if (turn.readSummary) return <StepFreeSummary turn={turn} />
  return null
}

function hasSettledAnswer(turn: Turn): boolean {
  return turn.answer !== null && !turn.answer.provisional
}

const TURN_SECTION = 'flex flex-col gap-2 px-4 pt-5 first:pt-1'

export const ConversationTurn = memo(function ConversationTurn({
  chatId,
  turn,
  isActive,
  isCommitted,
  onTriggerDiff,
  onLiveStatus,
}: ConversationTurnProps) {
  const isWorking = isActive && !hasSettledAnswer(turn)
  const isClosing = isActive && !isWorking
  const disclosure = useTurnDisclosure({ chatId: chatId, turn: turn, isWorking: isWorking })
  return (
    <section
      className={joinClassNames([TURN_SECTION, isCommitted ? 'ai-committed-item' : ''])}
      data-testid="ai-turn"
    >
      {turn.markers.map((marker) => (
        <ChatMarker key={marker.key} entry={marker} />
      ))}
      {turn.question !== null && <QuestionBubble text={turn.question} skill={turn.skill} />}
      <TurnWork
        turn={turn}
        isWorking={isWorking}
        disclosure={disclosure}
        onLiveStatus={onLiveStatus}
      />
      {turn.answer && <Answer answer={turn.answer} onTriggerDiff={onTriggerDiff} />}
      {turn.rowsAfterAnswer.length > 0 && (
        <StepList rows={turn.rowsAfterAnswer} disclosure={disclosure} isWorking={isClosing} />
      )}
      {isClosing && <ClosingWork turn={turn} />}
    </section>
  )
})
