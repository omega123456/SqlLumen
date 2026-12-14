import { useId, useState } from 'react'
import { ShieldCheck } from '@phosphor-icons/react'
import type { AccessSetting, ChatAccessSnapshot, ReasoningLevel } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ASSISTANT_BAND,
  ASSISTANT_SETTING_HINT,
  ASSISTANT_SETTING_ROW,
} from '../../lib/class-names-assistant'
import { FOCUS_RING } from '../../lib/focus-ring'
import {
  ACCESS_KIND_LABELS,
  ACCESS_KIND_TITLES,
  accessChoices,
  accessSummary,
  changeChatAccess,
  switchedSetting,
  type AccessKind,
} from '../../stores/ai-store/access'
import { Button } from '../common/Button'
import { Dropdown } from '../common/Dropdown'
import { Switch } from '../common/Switch'
import { ChatReasoning } from './ChatReasoning'

const ACCESS_KINDS: AccessKind[] = ['allowSelect', 'requireApproval']

const SOURCE_HINTS: Record<AccessSetting, string> = {
  inherit: 'Inherited from Assistant access',
  on: 'Set for this chat',
  off: 'Set for this chat',
}

export interface ChatAccessProps {
  connectionId: string
  chatId: string
  access: ChatAccessSnapshot
  reasoning?: ReasoningLevel | null
  isStreaming?: boolean
}

interface AccessUpdate {
  kind: AccessKind
  setting: AccessSetting
}

function useAccessChanger({ connectionId, chatId, access }: ChatAccessProps) {
  return ({ kind, setting }: AccessUpdate) =>
    void changeChatAccess({
      connectionId: connectionId,
      chatId: chatId,
      overrides: { ...access.overrides, [kind]: setting },
    })
}

function AccessCard({
  access,
  onChange,
}: {
  access: ChatAccessSnapshot
  onChange: (update: AccessUpdate) => void
}) {
  return (
    <div className={ASSISTANT_BAND} data-testid="ai-access-card">
      {ACCESS_KINDS.map((kind) => (
        <label key={kind} className={ASSISTANT_SETTING_ROW}>
          <span>
            {ACCESS_KIND_TITLES[kind]}
            <small className={ASSISTANT_SETTING_HINT}>{SOURCE_HINTS[access.overrides[kind]]}</small>
          </span>
          <Switch
            checked={access.effective[kind]}
            aria-label={ACCESS_KIND_TITLES[kind]}
            onChange={(event) =>
              onChange({ kind: kind, setting: switchedSetting(event.target.checked) })
            }
          />
        </label>
      ))}
    </div>
  )
}

function AccessDropdown({
  kind,
  access,
  onChange,
}: {
  kind: AccessKind
  access: ChatAccessSnapshot
  onChange: (update: AccessUpdate) => void
}) {
  const id = useId()
  const label = ACCESS_KIND_LABELS[kind]
  return (
    <Dropdown<AccessSetting>
      id={id}
      ariaLabel={`${ACCESS_KIND_TITLES[kind]} for this chat`}
      options={accessChoices(access.defaults[kind])}
      value={access.overrides[kind]}
      onChange={(setting) => onChange({ kind: kind, setting: setting })}
      triggerSize="filter"
      triggerWidth="auto"
      renderTriggerValue={() => `${label}: ${accessSummary(access, kind)}`}
      data-testid={`ai-access-${kind}`}
    />
  )
}

export function ChatAccess(props: ChatAccessProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const changeAccess = useAccessChanger(props)
  return (
    <div className="flex shrink-0 flex-col gap-2 px-3 py-2" data-testid="ai-chat-access">
      {isExpanded && <AccessCard access={props.access} onChange={changeAccess} />}
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <div className="flex items-center gap-1">
          <Button
            variant="bare"
            className={joinClassNames([
              'inline-flex size-6 cursor-pointer items-center justify-center rounded-control bg-transparent text-light-on-surface-variant hover:bg-light-fill-subtle-hover dark:text-dark-on-surface-variant dark:hover:bg-dark-fill-subtle-hover',
              FOCUS_RING,
            ])}
            aria-expanded={isExpanded}
            aria-label="Show chat access details"
            title="Chat access"
            onClick={() => setIsExpanded((expanded) => !expanded)}
            data-testid="ai-access-toggle"
          >
            <ShieldCheck size={14} />
          </Button>
          <AccessDropdown kind="allowSelect" access={props.access} onChange={changeAccess} />
        </div>
        <AccessDropdown kind="requireApproval" access={props.access} onChange={changeAccess} />
        <ChatReasoning
          connectionId={props.connectionId}
          chatId={props.chatId}
          reasoning={props.reasoning ?? null}
          disabled={props.isStreaming ?? false}
        />
      </div>
    </div>
  )
}
