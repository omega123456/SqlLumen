import {
  ShieldCheck,
  ShieldSlash,
  ShieldWarning,
  type Icon,
  type IconWeight,
} from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'
import type { AccessMode } from '../../stores/ai-store/access'

const MODE_ICONS: Record<AccessMode, Icon> = {
  off: ShieldSlash,
  ask: ShieldCheck,
  auto: ShieldWarning,
}

const MODE_ICON_TONES: Record<AccessMode, string> = {
  off: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
  ask: 'text-light-primary dark:text-dark-primary',
  auto: 'text-light-error dark:text-dark-error',
}

export const ACCESS_MODE_OPTION_ICON_SIZE = 16

export interface AccessModeIconProps {
  mode: AccessMode
  size: number
  weight: IconWeight
}

export function AccessModeIcon({ mode, size, weight }: AccessModeIconProps) {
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
