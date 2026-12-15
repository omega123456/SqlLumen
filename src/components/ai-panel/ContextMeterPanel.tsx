import { WarningCircle } from '@phosphor-icons/react'
import type { ChatContext } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import { AI_CONTEXT_METER_PANEL_POSITION, AI_CONTEXT_TONE_TEXT } from '../../lib/class-names-ai'
import { FOCUS_RING } from '../../lib/focus-ring'
import { newChat } from '../../stores/ai-store/sessions'
import { Button } from '../common/Button'
import {
  DROPDOWN_PANEL_FOOTER,
  DROPDOWN_PANEL_HEADING,
  FLYOUT_PANEL_SURFACE,
} from '../common/dropdown/dropdown-classes'
import {
  lastInputLabel,
  percentLabel,
  sourceLine,
  statusLine,
  suggestsNewChat,
  tokenLabel,
  type MeterReading,
} from './context-meter-model'
import { ContextMeterRing } from './ContextMeterRing'

const PANEL_HEADING = 'Context window'
const SETTINGS_NOTE = 'Window size is set in AI settings.'
const NEW_CHAT_LABEL = 'New chat'
const NO_VALUE = '—'
const STATUS_ICON_SIZE = 14

interface PanelRowProps {
  label: string
  value: string
  note?: string
}

function PanelRow({ label, value, note }: PanelRowProps) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="flex flex-col">
        <span className="text-light-on-surface dark:text-dark-on-surface">{label}</span>
        {note && (
          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {note}
          </span>
        )}
      </dt>
      <dd className="shrink-0 whitespace-nowrap text-light-on-surface tabular-nums dark:text-dark-on-surface">
        {value}
      </dd>
    </div>
  )
}

function StatusLine({ reading, context }: { reading: MeterReading; context: ChatContext }) {
  const status = statusLine(reading, context)
  if (!status) return null
  return (
    <p
      className={joinClassNames([
        'flex items-start gap-1.5 px-2.5 pb-1.5',
        AI_CONTEXT_TONE_TEXT[reading.tone],
      ])}
      data-testid="ai-context-panel-status"
    >
      {reading.failed && (
        <WarningCircle
          size={STATUS_ICON_SIZE}
          weight="fill"
          aria-hidden
          className="mt-0.5 shrink-0"
        />
      )}
      <span>{status}</span>
    </p>
  )
}

function PanelHeader({ reading }: { reading: MeterReading }) {
  return (
    <div className={joinClassNames([DROPDOWN_PANEL_HEADING, 'flex items-center justify-between'])}>
      <span>{PANEL_HEADING}</span>
      <span
        className={joinClassNames([
          'flex items-center gap-1.5 tabular-nums',
          AI_CONTEXT_TONE_TEXT[reading.tone],
        ])}
      >
        <ContextMeterRing fraction={reading.fraction} tone={reading.tone} />
        {percentLabel(reading)}
      </span>
    </div>
  )
}

function UsageRows({ reading }: { reading: MeterReading }) {
  const usage = reading.usage
  return (
    <dl className="px-2.5">
      <PanelRow label="Last input" value={lastInputLabel(reading)} />
      <PanelRow
        label="Summary starts at"
        value={usage ? tokenLabel(usage.summaryPointTokens) : NO_VALUE}
      />
      <PanelRow
        label="Reserved for the reply"
        value={usage ? tokenLabel(usage.replyReserveTokens) : NO_VALUE}
        note="Maximum reply length, including thinking"
      />
      <PanelRow
        label="Window size"
        value={usage ? tokenLabel(usage.contextWindowTokens) : NO_VALUE}
      />
    </dl>
  )
}

function PanelFooter({ reading, connectionId }: { reading: MeterReading; connectionId: string }) {
  return (
    <div
      className={joinClassNames([DROPDOWN_PANEL_FOOTER, 'flex items-center justify-between gap-2'])}
    >
      <span>{SETTINGS_NOTE}</span>
      {suggestsNewChat(reading) && (
        <Button
          variant="bare"
          onClick={() => void newChat(connectionId)}
          className={joinClassNames([
            'shrink-0 cursor-pointer rounded-control px-1.5 py-0.5 font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover',
            FOCUS_RING,
          ])}
          data-testid="ai-context-new-chat"
        >
          {NEW_CHAT_LABEL}
        </Button>
      )}
    </div>
  )
}

export interface ContextMeterPanelProps {
  id: string
  connectionId: string
  context: ChatContext
  reading: MeterReading
}

export function ContextMeterPanel({ id, connectionId, context, reading }: ContextMeterPanelProps) {
  return (
    <div
      id={id}
      role="region"
      aria-label={PANEL_HEADING}
      className={joinClassNames([
        AI_CONTEXT_METER_PANEL_POSITION,
        FLYOUT_PANEL_SURFACE,
        'font-body text-meta',
      ])}
      data-testid="ai-context-panel"
    >
      <PanelHeader reading={reading} />
      <UsageRows reading={reading} />
      <p className="px-2.5 pt-1 pb-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {sourceLine(reading)}
      </p>
      <StatusLine reading={reading} context={context} />
      <PanelFooter reading={reading} connectionId={connectionId} />
    </div>
  )
}
