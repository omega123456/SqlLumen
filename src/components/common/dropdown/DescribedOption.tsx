import type { ReactNode } from 'react'

export interface DescribedOptionProps {
  label: string
  description: string | undefined
  icon?: ReactNode
}

export function DescribedOption({ label, description, icon }: DescribedOptionProps) {
  return (
    <>
      {icon && <span className="mt-0.5 inline-flex shrink-0">{icon}</span>}
      <span className="flex min-w-0 flex-col">
        <span className="text-body text-light-on-surface dark:text-dark-on-surface">{label}</span>
        {description && (
          <span className="text-meta whitespace-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {description}
          </span>
        )}
      </span>
    </>
  )
}
