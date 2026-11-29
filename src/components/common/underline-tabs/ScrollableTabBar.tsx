import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import { useElementSize } from '../../../hooks/use-element-size'
import { joinClassNames } from '../../../lib/class-names'
import { dataFlag } from '../../../lib/data-attributes'
import { Button, type ButtonProps } from '../Button'
import { FOCUS_RING } from '../../../lib/focus-ring'
import {
  barContentClassName,
  barSuffixClassName,
  edgeZoneClassName,
  scrollableViewportClassName,
  wrapperClassName,
} from './tab-bar-classes'
import type {
  UnderlineTabBarProps,
  UnderlineTabBarVariant,
  UnderlineTabRowHeight,
} from './tab-bar-variants'

const EDGE_CHIP_ICON_SIZE = 14

interface ViewportBounds {
  left: number
  right: number
  atStart: boolean
  atEnd: boolean
}

const HIDDEN_EDGE_TOLERANCE_PX = 1

function hiddenTabSide(tabRect: DOMRect, bounds: ViewportBounds): 'start' | 'end' | null {
  const isHiddenAtStart = !bounds.atStart && tabRect.left < bounds.left - HIDDEN_EDGE_TOLERANCE_PX
  if (isHiddenAtStart) return 'start'
  const isHiddenAtEnd = !bounds.atEnd && tabRect.right > bounds.right + HIDDEN_EDGE_TOLERANCE_PX
  if (isHiddenAtEnd) return 'end'
  return null
}

const START_CHIP_CLEARANCE = 52

function tabItems(element: Element): Element[] {
  return Array.from(element.children).flatMap((child) =>
    getComputedStyle(child).display === 'contents' ? tabItems(child) : [child]
  )
}

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

function revealTab(tab: Element | undefined) {
  tab?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: scrollBehavior() })
}

function scrollViewportBy(viewport: HTMLElement, delta: number) {
  viewport.scrollBy({ left: delta, behavior: scrollBehavior() })
}

interface TabStripElements {
  viewportRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
}

interface HiddenTabCounts {
  start: number
  end: number
}

const NO_HIDDEN_TABS: HiddenTabCounts = { start: 0, end: 0 }

function viewportBounds(viewport: HTMLElement): ViewportBounds {
  const { scrollLeft, scrollWidth, clientWidth } = viewport
  const atStart = scrollLeft <= 1
  const atEnd = scrollLeft + clientWidth >= scrollWidth - 1
  const { left, right } = viewport.getBoundingClientRect()
  return { left: left, right: right, atStart: atStart, atEnd: atEnd }
}

function countHiddenTabs(viewport: HTMLElement, content: HTMLElement): HiddenTabCounts {
  const bounds = viewportBounds(viewport)
  const counts = { start: 0, end: 0 }
  for (const tab of tabItems(content)) {
    const hiddenSide = hiddenTabSide(tab.getBoundingClientRect(), bounds)
    if (hiddenSide === 'start') counts.start++
    if (hiddenSide === 'end') counts.end++
  }
  return counts
}

function useHiddenTabCounts({ viewportRef, contentRef }: TabStripElements) {
  const [hidden, setHidden] = useState<HiddenTabCounts>(NO_HIDDEN_TABS)

  const sync = () => {
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!viewport) return
    if (!content) return
    const counts = countHiddenTabs(viewport, content)
    setHidden((previous) => {
      const isUnchanged = previous.start === counts.start && previous.end === counts.end
      return isUnchanged ? previous : counts
    })
  }

  useLayoutEffect(sync)
  return { hidden: hidden, sync: sync }
}

function useKeepActiveTabVisible(
  contentRef: RefObject<HTMLDivElement | null>,
  overflowing: boolean
) {
  useLayoutEffect(() => {
    if (!overflowing) return
    contentRef.current
      ?.querySelector('[data-active], [aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [contentRef, overflowing])
}

function useVerticalWheelScrollsHorizontally(viewportRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return undefined
    const onWheel = (event: WheelEvent) => {
      const isMostlyHorizontal = Math.abs(event.deltaY) <= Math.abs(event.deltaX)
      if (isMostlyHorizontal) return
      if (viewport.scrollWidth <= viewport.clientWidth) return
      event.preventDefault()
      viewport.scrollLeft += event.deltaY
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [viewportRef])
}

function scrollToStartTab(viewport: HTMLElement, content: HTMLElement) {
  const { left, right } = viewport.getBoundingClientRect()
  const edge = left + START_CHIP_CLEARANCE
  const hidden = tabItems(content).filter((tab) => tab.getBoundingClientRect().left < edge - 1)
  const target = hidden.filter((tab) => tab.getBoundingClientRect().right < right - 1).pop()
  if (target) {
    revealTab(target)
    return
  }
  const overhanging = hidden.pop()
  if (overhanging) scrollViewportBy(viewport, overhanging.getBoundingClientRect().left - edge)
}

function scrollToEndTab(viewport: HTMLElement, content: HTMLElement) {
  const { left, right } = viewport.getBoundingClientRect()
  const hidden = tabItems(content).filter((tab) => tab.getBoundingClientRect().right > right + 1)
  const target = hidden.find(
    (tab) => tab.getBoundingClientRect().left > left + START_CHIP_CLEARANCE + 1
  )
  if (target) {
    revealTab(target)
    return
  }
  const overhanging = hidden[0]
  if (overhanging) scrollViewportBy(viewport, overhanging.getBoundingClientRect().right - right)
}

function scrollStrip(
  elements: TabStripElements,
  scroll: (viewport: HTMLElement, content: HTMLElement) => void
) {
  const viewport = elements.viewportRef.current
  const content = elements.contentRef.current
  if (!viewport) return
  if (!content) return
  scroll(viewport, content)
}

function EdgeChipButton(props: ButtonProps) {
  return (
    <Button
      variant="bare"
      className={joinClassNames([
        'inline-flex h-control-sm min-w-10 items-center justify-center gap-1 rounded-control bg-transparent px-2 font-body text-caption font-semibold text-light-on-surface-variant tabular-nums whitespace-nowrap cursor-default dark:text-dark-on-surface-variant',
        FOCUS_RING,
        'not-disabled:hover:bg-light-fill-subtle-hover dark:not-disabled:hover:bg-dark-fill-subtle-hover not-disabled:hover:text-light-on-surface dark:not-disabled:hover:text-dark-on-surface not-disabled:active:bg-light-fill-subtle-pressed dark:not-disabled:active:bg-dark-fill-subtle-pressed disabled:opacity-40',
      ])}
      {...props}
    />
  )
}

interface EdgeChipProps {
  hiddenCount: number
  variant: UnderlineTabBarVariant
  onClick: () => void
}

function StartChip({ hiddenCount, variant, onClick }: EdgeChipProps) {
  return (
    <div className={edgeZoneClassName('start', variant)}>
      <EdgeChipButton
        aria-label={`Scroll tabs left, ${hiddenCount} hidden`}
        data-testid="tab-strip-scroll-start"
        onClick={onClick}
      >
        <CaretLeftIcon size={EDGE_CHIP_ICON_SIZE} aria-hidden="true" />
        {hiddenCount}
      </EdgeChipButton>
    </div>
  )
}

function EndChip({ hiddenCount, variant, onClick }: EdgeChipProps) {
  const hasHiddenTabs = hiddenCount > 0
  return (
    <div className={edgeZoneClassName('end', variant)}>
      <EdgeChipButton
        aria-label={
          hasHiddenTabs
            ? `Scroll tabs right, ${hiddenCount} hidden`
            : 'Scroll tabs right, no more tabs'
        }
        data-testid="tab-strip-scroll-end"
        disabled={!hasHiddenTabs}
        onClick={onClick}
      >
        {hasHiddenTabs ? hiddenCount : null}
        <CaretRightIcon size={EDGE_CHIP_ICON_SIZE} aria-hidden="true" />
      </EdgeChipButton>
    </div>
  )
}

interface TabStripViewportProps {
  viewportRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
  variant: UnderlineTabBarVariant
  rowHeight: UnderlineTabRowHeight
  overflowing: boolean
  onScroll: () => void
  children: ReactNode
}

function TabStripViewport({
  viewportRef,
  contentRef,
  variant,
  rowHeight,
  overflowing,
  onScroll,
  children,
}: TabStripViewportProps) {
  const shapeOptions = { variant: variant, rowHeight: rowHeight }
  const viewportOptions = { ...shapeOptions, overflowing: overflowing }
  return (
    <div
      ref={viewportRef}
      className={scrollableViewportClassName(viewportOptions)}
      data-variant={variant}
      data-testid="tab-strip-viewport"
      onScroll={onScroll}
    >
      <div
        ref={contentRef}
        className={barContentClassName(shapeOptions)}
        data-testid="tab-strip-content"
      >
        {children}
      </div>
    </div>
  )
}

export function ScrollableTabBar({
  children,
  className,
  'data-testid': testId,
  prefix,
  suffix,
  variant = 'default',
  rowHeight = 'default',
}: UnderlineTabBarProps) {
  const areaRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const elements: TabStripElements = { viewportRef: viewportRef, contentRef: contentRef }
  const overflowing = useElementSize(contentRef).width > useElementSize(areaRef).width
  const { hidden, sync } = useHiddenTabCounts(elements)
  useKeepActiveTabVisible(contentRef, overflowing)
  useVerticalWheelScrollsHorizontally(viewportRef)

  const hasHiddenStartTabs = overflowing && hidden.start > 0

  return (
    <div
      className={wrapperClassName({ variant: variant, className: className })}
      data-variant={variant}
      data-testid={testId}
      data-overflowing={dataFlag(overflowing)}
    >
      {prefix}
      <div
        ref={areaRef}
        className="relative flex grow basis-0 min-w-0 items-stretch"
        data-testid="tab-strip-area"
      >
        {hasHiddenStartTabs ? (
          <StartChip
            hiddenCount={hidden.start}
            variant={variant}
            onClick={() => scrollStrip(elements, scrollToStartTab)}
          />
        ) : null}
        <TabStripViewport
          viewportRef={viewportRef}
          contentRef={contentRef}
          variant={variant}
          rowHeight={rowHeight}
          overflowing={overflowing}
          onScroll={sync}
        >
          {children}
        </TabStripViewport>
        {overflowing ? (
          <EndChip
            hiddenCount={hidden.end}
            variant={variant}
            onClick={() => scrollStrip(elements, scrollToEndTab)}
          />
        ) : null}
      </div>
      {suffix ? <div className={barSuffixClassName(rowHeight)}>{suffix}</div> : null}
    </div>
  )
}
