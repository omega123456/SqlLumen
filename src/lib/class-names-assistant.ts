import type { QueryTone } from '../components/ai-panel/query-status'
import { joinClassNames, SCROLLBAR } from './class-names'
import { FOCUS_RING } from './focus-ring'

export const ASSISTANT_SURFACE =
  'flex h-full min-h-0 flex-col overflow-hidden bg-light-surface-container text-body text-light-on-surface dark:bg-dark-surface-container dark:text-dark-on-surface'

export const ASSISTANT_QUIET = 'text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ASSISTANT_STRONG = 'text-light-on-surface dark:text-dark-on-surface'

export const ASSISTANT_ACCENT = 'text-light-primary dark:text-dark-primary'

export const ASSISTANT_ACCENT_ICON = 'shrink-0 text-light-primary dark:text-dark-primary'

export const ASSISTANT_DIVIDER = 'border-light-stroke-divider dark:border-dark-stroke-divider'

export const ASSISTANT_HOVER =
  'hover:bg-light-fill-subtle-hover dark:hover:bg-dark-fill-subtle-hover'

export const ASSISTANT_SUBTLE_TEXT =
  'text-meta wrap-anywhere text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ASSISTANT_DETAIL_TEXT =
  'text-row wrap-anywhere whitespace-pre-wrap text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ASSISTANT_ROW_BUTTON = joinClassNames([
  'flex w-full cursor-pointer items-center rounded-control text-left',
  ASSISTANT_HOVER,
  FOCUS_RING,
])

export const ASSISTANT_INLINE_BUTTON = joinClassNames([
  'flex h-7 cursor-pointer items-center gap-1.5 rounded-control px-1.5',
  ASSISTANT_HOVER,
  FOCUS_RING,
])

export const ASSISTANT_SQL = joinClassNames([
  'overflow-auto font-mono text-mono wrap-anywhere whitespace-pre-wrap text-light-on-surface dark:text-dark-on-surface',
  SCROLLBAR,
])

export const ACTIVITY_ROW_INDENT = 'pl-5.5'

export const QUERY_TONE_CLASSES: Record<QueryTone, string> = {
  attention: 'font-semibold text-light-primary dark:text-dark-primary',
  warning: 'text-light-warning dark:text-dark-warning',
  neutral: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
}
