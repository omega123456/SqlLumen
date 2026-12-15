import { useState } from 'react'
import { ArrowUpIcon, CodeIcon, SquareIcon, XIcon } from '@phosphor-icons/react'
import { joinClassNames } from '../../../lib/class-names'
import {
  AI_COMPOSER_CONTEXT_ROW,
  AI_COMPOSER_ROUND_SEND,
  AI_COMPOSER_ROUND_STOP,
} from '../../../lib/class-names-ai'
import { FOCUS_RING } from '../../../lib/focus-ring'
import { useAssistantStore } from '../../../stores/ai-store/sessions'
import { clearPendingAttachment } from '../../../stores/ai-store/attachments'
import { Button } from '../../common/Button'
import { InstructionsButton, InstructionsPopover } from '../ComposerInstructions'
import { useProfileInstructions } from './use-composer-command'

const CONTEXT_ROW_LABEL = 'Selection'
const CONTEXT_ICON_SIZE = 14
const REMOVE_ICON_SIZE = 12
const SEND_ICON_SIZE = 15
const STOP_ICON_SIZE = 11

interface AttachedContextRowProps {
  sql: string
  onRemove: () => void
}

function AttachedContextRow({ sql, onRemove }: AttachedContextRowProps) {
  return (
    <div className={AI_COMPOSER_CONTEXT_ROW} data-testid="ai-context-chip">
      <CodeIcon
        size={CONTEXT_ICON_SIZE}
        aria-hidden
        className="shrink-0 text-light-primary dark:text-dark-primary"
      />
      <span className="shrink-0">{CONTEXT_ROW_LABEL}</span>
      <span
        className="min-w-0 flex-1 truncate font-mono text-light-on-surface dark:text-dark-on-surface"
        title={sql}
      >
        {sql}
      </span>
      <Button
        variant="bare"
        className={joinClassNames([
          'inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-control bg-transparent hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover',
          FOCUS_RING,
        ])}
        onClick={onRemove}
        title="Remove context"
        aria-label="Remove attached SQL context"
        data-testid="ai-context-chip-remove"
      >
        <XIcon size={REMOVE_ICON_SIZE} />
      </Button>
    </div>
  )
}

interface SendOrStopButtonProps {
  isGenerating: boolean
  canSend: boolean
  onSend: () => void
  onStop: () => void
}

export function SendOrStopButton({ isGenerating, canSend, onSend, onStop }: SendOrStopButtonProps) {
  if (isGenerating) {
    return (
      <Button
        variant="bare"
        className={joinClassNames([AI_COMPOSER_ROUND_STOP, FOCUS_RING])}
        onClick={onStop}
        title="Stop answering"
        aria-label="Stop answering"
        data-testid="ai-stop-button"
      >
        <SquareIcon size={STOP_ICON_SIZE} weight="fill" />
      </Button>
    )
  }
  return (
    <Button
      variant="bare"
      className={joinClassNames([AI_COMPOSER_ROUND_SEND, FOCUS_RING])}
      onClick={onSend}
      disabled={!canSend}
      title="Send (Enter)"
      aria-label="Send message"
      data-testid="ai-send-button"
    >
      <ArrowUpIcon size={SEND_ICON_SIZE} weight="bold" />
    </Button>
  )
}

export function ChatInstructions({ connectionId }: { connectionId: string }) {
  const instructions = useProfileInstructions(connectionId)
  const [open, setOpen] = useState(false)
  return (
    <>
      {open && <InstructionsPopover instructions={instructions} onClose={() => setOpen(false)} />}
      <InstructionsButton
        scopeCount={instructions.preview.entries.length}
        open={open}
        onToggle={() => setOpen(!open)}
      />
    </>
  )
}

export function AttachedContext({ connectionId }: { connectionId: string }) {
  const attachedContext = useAssistantStore(
    (state) => state.pendingAttachments[connectionId] ?? null
  )
  if (!attachedContext) return null
  return (
    <AttachedContextRow
      sql={attachedContext.sql}
      onRemove={() => clearPendingAttachment(connectionId)}
    />
  )
}
