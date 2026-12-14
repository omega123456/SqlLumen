import {
  ShieldCheck,
  ShieldSlash,
  ShieldWarning,
  type Icon,
  type IconWeight,
} from '@phosphor-icons/react'
import type { ChatAccessSnapshot } from '../../lib/ai-commands'
import { joinClassNames } from '../../lib/class-names'
import {
  ACCESS_MODES,
  ACCESS_MODE_OVERRIDES,
  ACCESS_MODE_TEXT,
  accessModeOf,
  changeChatAccess,
  type AccessMode,
} from '../../stores/ai-store/access'
import type { DropdownOption } from '../common/Dropdown'
import { ComposerMenu } from './ComposerMenu'

const MENU_HEADING = 'Database access for this chat'
const DEFAULTS_NOTE = 'New chats start from the default in AI settings.'
const TRIGGER_ICON_SIZE = 15
const OPTION_ICON_SIZE = 16

const MODE_ICONS: Record<AccessMode, Icon> = {
  off: ShieldSlash,
  ask: ShieldCheck,
  auto: ShieldWarning,
}

const TRIGGER_ICON_WEIGHTS: Record<AccessMode, IconWeight> = {
  off: 'regular',
  ask: 'regular',
  auto: 'fill',
}

const MODE_TEXT_TONES: Record<AccessMode, string> = {
  off: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
  ask: 'text-light-on-surface dark:text-dark-on-surface',
  auto: 'text-light-error dark:text-dark-error',
}

const MODE_ICON_TONES: Record<AccessMode, string> = {
  off: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
  ask: 'text-light-primary dark:text-dark-primary',
  auto: 'text-light-error dark:text-dark-error',
}

const MODE_OPTIONS: DropdownOption<AccessMode>[] = ACCESS_MODES.map((mode) => ({
  value: mode,
  label: ACCESS_MODE_TEXT[mode].title,
  description: ACCESS_MODE_TEXT[mode].description,
}))

interface AccessModeIconProps {
  mode: AccessMode
  size: number
  weight: IconWeight
}

function AccessModeIcon({ mode, size, weight }: AccessModeIconProps) {
  const ModeIcon = MODE_ICONS[mode]
  return (
    <ModeIcon
      size={size}
      weight={weight}
      aria-hidden
      className={joinClassNames(['shrink-0', MODE_ICON_TONES[mode]])}
    />
  )
}

export interface ChatAccessProps {
  connectionId: string
  chatId: string
  access: ChatAccessSnapshot
}

export function ChatAccess({ connectionId, chatId, access }: ChatAccessProps) {
  const mode = accessModeOf(access)
  const text = ACCESS_MODE_TEXT[mode]
  return (
    <ComposerMenu<AccessMode>
      options={MODE_OPTIONS}
      value={mode}
      onChange={(nextMode) =>
        void changeChatAccess({
          connectionId: connectionId,
          chatId: chatId,
          overrides: ACCESS_MODE_OVERRIDES[nextMode],
        })
      }
      ariaLabel={`Database access: ${text.title}`}
      heading={MENU_HEADING}
      footer={DEFAULTS_NOTE}
      trigger={
        <>
          <AccessModeIcon
            mode={mode}
            size={TRIGGER_ICON_SIZE}
            weight={TRIGGER_ICON_WEIGHTS[mode]}
          />
          <span className="truncate font-semibold">{text.short}</span>
        </>
      }
      triggerTone={MODE_TEXT_TONES[mode]}
      optionIcon={(optionMode) => (
        <AccessModeIcon mode={optionMode} size={OPTION_ICON_SIZE} weight="regular" />
      )}
      data-testid="ai-access-mode"
    />
  )
}
