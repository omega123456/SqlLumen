import type { QueryTone } from '../components/ai-panel/query-step-summary'
import { joinClassNames } from './class-names'
import { FOCUS_RING } from './focus-ring'

export const ASSISTANT_SURFACE =
  'flex h-full min-h-0 flex-col overflow-hidden bg-light-surface-container text-body text-light-on-surface dark:bg-dark-surface-container dark:text-dark-on-surface'

export const ASSISTANT_HEADER =
  'flex h-command-bar shrink-0 items-center gap-2 border-b border-light-stroke-divider bg-light-surface-container pr-1.5 pl-3.5 dark:border-dark-stroke-divider dark:bg-dark-surface-container'

export const ASSISTANT_HEADER_TITLE =
  'flex-1 truncate font-body text-body font-semibold text-light-on-surface dark:text-dark-on-surface'

export const ASSISTANT_ACCENT_ICON = 'shrink-0 text-light-primary dark:text-dark-primary'

export const ASSISTANT_META =
  'flex min-w-0 items-center gap-1.75 text-meta text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ASSISTANT_CONTEXT_ROW =
  'flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-light-stroke-control-bottom px-3.5 py-2 text-meta text-light-on-surface-variant dark:border-dark-stroke-control-bottom dark:text-dark-on-surface-variant'

export const ASSISTANT_SNIPPET =
  'overflow-hidden rounded-card border border-light-stroke-control-bottom bg-light-surface-container-lowest dark:border-dark-stroke-control-bottom dark:bg-dark-surface-container-lowest'

export const ASSISTANT_SNIPPET_HEADER =
  'flex flex-wrap items-center justify-between gap-2 border-b border-light-stroke-control-bottom px-3 py-2 text-meta dark:border-dark-stroke-control-bottom'

export const ASSISTANT_SNIPPET_FOOTER =
  'flex flex-wrap items-center gap-2 border-t border-light-stroke-control-bottom px-3 py-2 dark:border-dark-stroke-control-bottom'

export const ASSISTANT_SNIPPET_CODE =
  'overflow-x-auto p-3 font-mono text-mono wrap-anywhere whitespace-pre-wrap text-light-on-surface dark:text-dark-on-surface'

export const ASSISTANT_BAND =
  'rounded-card border border-light-stroke-control-bottom bg-light-surface-container-lowest px-3 dark:border-dark-stroke-control-bottom dark:bg-dark-surface-container-lowest'

export const ASSISTANT_SETTING_ROW =
  'flex flex-nowrap items-center justify-between gap-3 border-b border-light-stroke-control-bottom py-2.5 last:border-b-0 dark:border-dark-stroke-control-bottom'

export const ASSISTANT_SETTING_HINT =
  'mt-0.5 block text-meta text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ASSISTANT_SUBTLE_TEXT =
  'text-meta wrap-anywhere text-light-on-surface-variant dark:text-dark-on-surface-variant'

export const ACTIVITY_ROW_INDENT = 'pl-5.5'

export const ASSISTANT_ROW_ACTION =
  'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-control px-1 text-meta font-semibold text-light-primary hover:bg-light-fill-subtle-hover dark:text-dark-primary dark:hover:bg-dark-fill-subtle-hover'

export const ASSISTANT_ROW_TOGGLE = joinClassNames([
  ASSISTANT_ROW_ACTION,
  'ml-auto py-0.5',
  FOCUS_RING,
])

export const ASSISTANT_TEXT_TOGGLE = joinClassNames([
  'self-start cursor-pointer rounded-control text-meta font-semibold text-light-primary hover:underline dark:text-dark-primary',
  FOCUS_RING,
])

export const QUERY_TONE_CLASSES: Record<QueryTone, string> = {
  attention: 'font-semibold text-light-primary dark:text-dark-primary',
  warning: 'text-light-warning dark:text-dark-warning',
  neutral: '',
}
