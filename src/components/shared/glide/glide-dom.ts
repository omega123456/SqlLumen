export const GLIDE_SCROLLER_CLASS = 'dvn-scroller'

export const GLIDE_SCROLLER_SELECTOR = `.${GLIDE_SCROLLER_CLASS}`

export function findGlideScroller(host: HTMLElement): HTMLElement | null {
  return host.querySelector<HTMLElement>(GLIDE_SCROLLER_SELECTOR)
}
