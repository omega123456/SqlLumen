import type { ReactNode } from 'react'
import type { Icon } from '@phosphor-icons/react'
import { joinClassNames } from '../../lib/class-names'

interface SettingsRowProps {
  icon?: Icon
  title: string
  description?: ReactNode
  children: ReactNode
  disabled?: boolean
}

const ROW_SURFACES = {
  card: 'min-h-17 rounded-card border border-light-stroke-card bg-light-surface-container-high pl-4 dark:border-dark-stroke-card dark:bg-dark-surface-container-high',
  detail:
    'min-h-15 border-t border-light-stroke-divider pl-13 max-medium:pl-4 dark:border-dark-stroke-divider',
}

export function SettingsRow({
  icon: RowIcon,
  title,
  description,
  children,
  disabled,
}: SettingsRowProps) {
  const surface = RowIcon ? 'card' : 'detail'
  return (
    <div
      className={joinClassNames([
        'flex items-center gap-4 py-3 pr-4 max-medium:flex-col max-medium:items-start max-medium:gap-2',
        ROW_SURFACES[surface],
      ])}
    >
      <div className="flex min-w-0 flex-1 items-center gap-4">
        {RowIcon && <RowIcon size={20} className="shrink-0" aria-hidden />}
        <div className="min-w-0 wrap-anywhere">
          <p
            className={joinClassNames([
              'text-body',
              disabled ? 'text-light-text-disabled dark:text-dark-text-disabled' : undefined,
            ])}
          >
            {title}
          </p>
          {description && (
            <div className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {description}
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  )
}
