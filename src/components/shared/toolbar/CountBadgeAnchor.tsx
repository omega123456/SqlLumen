import type { ReactNode } from 'react'
import { COUNT_BADGE, joinClassNames } from '../../../lib/class-names'

interface CountBadgeAnchorProps {
  badge: string | null
  badgeTestId: string
  children: ReactNode
}

export function CountBadgeAnchor({ badge, badgeTestId, children }: CountBadgeAnchorProps) {
  return (
    <div className="relative -mt-1 flex items-center overflow-visible pt-1">
      {children}
      {badge !== null && (
        <span
          className={joinClassNames([
            COUNT_BADGE,
            'pointer-events-none absolute -top-1 -right-1 px-0.5',
          ])}
          data-testid={badgeTestId}
        >
          {badge}
        </span>
      )}
    </div>
  )
}
