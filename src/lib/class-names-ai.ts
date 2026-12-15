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

export const AI_CONTEXT_METER_TRIGGER =
  'inline-flex h-control-sm shrink-0 cursor-pointer items-center gap-1 rounded-control bg-transparent px-1.5 font-body text-size-row whitespace-nowrap tabular-nums hover:bg-light-fill-subtle-hover aria-expanded:bg-light-fill-subtle-pressed dark:hover:bg-dark-fill-subtle-hover dark:aria-expanded:bg-dark-fill-subtle-pressed'

export const AI_CONTEXT_METER_TOOLTIP =
  'absolute right-0 bottom-full z-20 mb-1.5 rounded-control border border-light-stroke-flyout bg-light-surface-container-high px-2 py-1.25 text-caption whitespace-nowrap text-light-on-surface shadow-light-flyout dark:border-dark-stroke-flyout dark:bg-dark-surface-container-high dark:text-dark-on-surface dark:shadow-dark-flyout'

export const AI_CONTEXT_METER_PANEL_POSITION = 'absolute right-0 bottom-full z-10 mb-2 w-72'

export const AI_CONTEXT_TONE_TEXT = {
  quiet: 'text-light-on-surface-variant dark:text-dark-on-surface-variant',
  warning: 'text-light-warning dark:text-dark-warning',
  error: 'text-light-error dark:text-dark-error',
} as const

export const AI_COMPOSER_MENU_POPUP =
  'absolute bottom-full left-0 z-10 mb-1.5 flex w-full animate-fade-in flex-col overflow-hidden rounded-overlay border border-light-stroke-flyout bg-light-surface-container-high shadow-light-flyout window-blurred:animate-fade-in-paused dark:border-dark-stroke-flyout dark:bg-dark-surface-container-high dark:shadow-dark-flyout'

export const AI_COMPOSER_KEYCAP =
  'inline-flex h-5 min-w-5 items-center justify-center rounded-key-badge border border-light-outline-variant bg-light-surface-container px-1 font-mono text-size-key-hint text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface-container dark:text-dark-on-surface'

export const AI_SLASH_ICON_TILE_STATE = {
  active:
    'flex size-8 shrink-0 items-center justify-center rounded-control bg-light-primary-a12 text-light-primary dark:bg-dark-primary-a12 dark:text-dark-primary',
  idle: 'flex size-8 shrink-0 items-center justify-center rounded-control bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container dark:text-dark-on-surface-variant',
} as const

export const AI_SKILL_PILL =
  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-pill bg-light-primary-a12 pr-1 pl-2.5 text-size-row font-semibold text-light-primary dark:bg-dark-primary-a12 dark:text-dark-primary'
