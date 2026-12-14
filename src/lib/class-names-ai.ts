import { joinClassNames, SCROLLBAR } from './class-names'

export const AI_COMPOSER_POPUP = joinClassNames([
  'absolute bottom-full left-0 z-10 mb-1 max-h-60 w-full animate-fade-in overflow-y-auto rounded-overlay bg-light-surface-container-high py-2 shadow-light-flyout window-blurred:animate-fade-in-paused dark:bg-dark-surface-container-high dark:shadow-dark-flyout',
  SCROLLBAR,
])

export const AI_COMPOSER_FRAME = 'shrink-0 px-3.5 pt-1 pb-3.5'

export const AI_COMPOSER_CARD =
  'relative flex flex-col rounded-tile border border-light-stroke-card bg-light-surface-container-high transition-border-color focus-within:border-light-primary dark:border-dark-stroke-card dark:bg-dark-surface-container-high dark:focus-within:border-dark-primary'

export const AI_COMPOSER_TEXTAREA = joinClassNames([
  'block w-full resize-none overflow-y-auto bg-transparent px-3 py-2 font-body text-body text-light-on-surface outline-none placeholder:text-light-outline disabled:cursor-not-allowed dark:text-dark-on-surface dark:placeholder:text-dark-outline',
  SCROLLBAR,
])

export const AI_COMPOSER_FOOTER = '@container flex items-center gap-0.5 px-1.5 pb-1.5'

export const AI_COMPOSER_CONTEXT_ROW =
  'mx-3 flex h-8 items-center gap-2 border-b border-light-stroke-divider text-size-caption text-light-on-surface-variant dark:border-dark-stroke-divider dark:text-dark-on-surface-variant'

export const AI_COMPOSER_ROUND_SEND =
  'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-pill bg-light-primary text-light-on-primary hover:bg-light-accent-hover disabled:cursor-default disabled:bg-light-fill-subtle-pressed disabled:text-light-text-disabled dark:bg-dark-primary dark:text-dark-on-primary dark:hover:bg-dark-accent-hover dark:disabled:bg-dark-fill-subtle-pressed dark:disabled:text-dark-text-disabled'

export const AI_COMPOSER_ROUND_STOP =
  'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-pill bg-light-on-surface text-light-surface-container-high dark:bg-dark-on-surface dark:text-dark-surface-container-high'

export const AI_COMPOSER_QUIET_TEXT =
  'text-light-on-surface-variant dark:text-dark-on-surface-variant'
