import type { ReactNode } from 'react'
import type { Icon } from '@phosphor-icons/react'

const SCOPE_ICON_SIZE = 20

export const SCOPE_CARD =
  'rounded-card border border-light-stroke-card bg-light-surface-container-high dark:border-dark-stroke-card dark:bg-dark-surface-container-high'

export const SCOPE_CARD_DIVIDER =
  'border-t border-light-stroke-divider dark:border-dark-stroke-divider'

export interface ScopeCardHeading {
  icon: Icon
  title: string
  description: string
}

export interface ScopeCardHeaderContentProps {
  heading: ScopeCardHeading
  aside: ReactNode
}

export function ScopeCardHeaderContent({ heading, aside }: ScopeCardHeaderContentProps) {
  const ScopeIcon = heading.icon
  return (
    <>
      <ScopeIcon size={SCOPE_ICON_SIZE} className="shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 wrap-anywhere">
        <span className="block text-body">{heading.title}</span>
        <span className="block text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {heading.description}
        </span>
      </span>
      {aside}
    </>
  )
}

export function ScopeCardHeader(props: ScopeCardHeaderContentProps) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <ScopeCardHeaderContent {...props} />
    </div>
  )
}
