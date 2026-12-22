import { useContext } from 'react'
import { WarningCircleIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import { ASSISTANT_QUIET, ASSISTANT_STRONG } from '../../../lib/class-names-assistant'
import { askQuestion, dismissConnectionError } from '../../../stores/ai-store/sessions'
import { useSettingsStore } from '../../../stores/settings-store'
import { Button } from '../../common/Button'
import { DockFocusContext } from './dock-focus'
import type { SettledOutcome } from './dock-model'
import { outcomeNotice, type OutcomeAction } from './outcome-notices'
import type { DockTarget } from './use-dock'

const NOTICE_ICON_SIZE = 16
const CONNECTION_ERROR_TITLE = 'The assistant request failed'

type NoticeTone = 'warning' | 'error'

const NOTICE_ICON_CLASSES: Record<NoticeTone, string> = {
  warning: 'mt-0.5 shrink-0 text-light-warning dark:text-dark-warning',
  error: 'mt-0.5 shrink-0 text-light-error dark:text-dark-error',
}

const ACTION_LABELS: Record<OutcomeAction, string> = {
  retry: 'Ask again',
  settings: 'AI settings',
  continue: 'Continue',
}

const ACTION_TEST_IDS: Partial<Record<OutcomeAction, string>> = {
  retry: 'ai-error-retry-button',
}

interface NoticeTextProps {
  tone: NoticeTone
  title: string
  text: string
}

function NoticeText({ tone, title, text }: NoticeTextProps) {
  return (
    <div className="flex items-start gap-2">
      <WarningCircleIcon
        size={NOTICE_ICON_SIZE}
        weight="fill"
        className={NOTICE_ICON_CLASSES[tone]}
        aria-hidden
      />
      <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
        <strong className={joinClassNames(['text-body font-semibold', ASSISTANT_STRONG])}>
          {title}
        </strong>
        <span className={joinClassNames(['text-row', ASSISTANT_QUIET])}>{text}</span>
      </span>
    </div>
  )
}

export interface ConnectionErrorNoticeProps {
  connectionId: string
  message: string
}

export function ConnectionErrorNotice({ connectionId, message }: ConnectionErrorNoticeProps) {
  const returnFocusRef = useContext(DockFocusContext)
  return (
    <div
      ref={returnFocusRef}
      tabIndex={-1}
      data-dock-focus-target
      className="flex flex-col gap-2.5 outline-none"
      data-testid="ai-error-banner"
    >
      <NoticeText tone="error" title={CONNECTION_ERROR_TITLE} text={message} />
      <div className="flex gap-2">
        <Button variant="subtle" size="sm" onClick={() => dismissConnectionError(connectionId)}>
          Dismiss
        </Button>
      </div>
    </div>
  )
}

export interface OutcomeNoticeProps {
  target: DockTarget
  outcome: SettledOutcome
  onContinue: () => void
}

type ActionHandlers = Record<OutcomeAction, (() => void) | undefined>

function retryHandler({ target, outcome }: OutcomeNoticeProps): (() => void) | undefined {
  const { connectionId, chatId } = target
  const { question } = outcome
  if (!chatId) return undefined
  if (!question) return undefined
  return () =>
    void askQuestion({
      connectionId: connectionId,
      chatId: chatId,
      question: question,
      skill: outcome.skill ?? undefined,
      keepsDraft: true,
    })
}

function actionHandlers(props: OutcomeNoticeProps): ActionHandlers {
  return {
    retry: retryHandler(props),
    settings: () => useSettingsStore.getState().openDialog('ai'),
    continue: props.onContinue,
  }
}

interface ActionButtonsProps {
  actions: OutcomeAction[]
  handlers: ActionHandlers
  emphasisesFirst: boolean
}

function ActionButtons({ actions, handlers, emphasisesFirst }: ActionButtonsProps) {
  const available = actions.filter((action) => handlers[action])
  return available.map((action, index) => {
    const isEmphasised = emphasisesFirst && index === 0
    return (
      <Button
        key={action}
        size="sm"
        variant={isEmphasised ? 'accent' : 'subtle'}
        onClick={handlers[action]}
        data-testid={ACTION_TEST_IDS[action]}
      >
        {ACTION_LABELS[action]}
      </Button>
    )
  })
}

export function OutcomeNotice(props: OutcomeNoticeProps) {
  const returnFocusRef = useContext(DockFocusContext)
  const { outcome } = props
  const { title, text, actions } = outcomeNotice(outcome)
  const handlers = actionHandlers(props)
  const isQuiet = outcome.outcome === 'stopped'
  const tone: NoticeTone = outcome.outcome === 'failed' ? 'error' : 'warning'
  return (
    <div
      ref={returnFocusRef}
      tabIndex={-1}
      data-dock-focus-target
      className="outline-none"
      data-testid="ai-turn-outcome"
    >
      {isQuiet && (
        <div className="flex h-7 items-center gap-2">
          <span className={joinClassNames(['flex-1 text-row', ASSISTANT_QUIET])}>{title}</span>
          <ActionButtons actions={actions} handlers={handlers} emphasisesFirst={false} />
        </div>
      )}
      {!isQuiet && (
        <div className="flex flex-col gap-2.5">
          <NoticeText tone={tone} title={title} text={text} />
          <div className="flex gap-2">
            <ActionButtons actions={actions} handlers={handlers} emphasisesFirst />
          </div>
        </div>
      )}
    </div>
  )
}
