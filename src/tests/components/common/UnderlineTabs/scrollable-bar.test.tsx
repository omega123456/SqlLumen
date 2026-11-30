import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UnderlineTabBar } from '../../../../components/common/UnderlineTabs'
import { defineScrollMetric, domRect } from '../../../helpers/dom-test-utils'
import { SCROLL_TAB_LAYOUT_FIXTURES } from './UnderlineTabs.fixtures'
import { lastScrollTarget } from './test-helpers'

describe('UnderlineTabs', () => {
  describe('scrollable bar', () => {
    const TAB_WIDTH = SCROLL_TAB_LAYOUT_FIXTURES.defaultTabWidth
    const VIEWPORT_WIDTH = SCROLL_TAB_LAYOUT_FIXTURES.viewportWidth
    const callbacks = new Map<Element, ResizeObserverCallback>()
    const OriginalResizeObserver = globalThis.ResizeObserver
    let scroll = 0

    beforeEach(() => {
      scroll = 0
      callbacks.clear()
      globalThis.ResizeObserver = class {
        constructor(private callback: ResizeObserverCallback) {}
        observe(element: Element) {
          callbacks.set(element, this.callback)
        }
        unobserve() {}
        disconnect() {}
      }
    })

    afterEach(() => {
      globalThis.ResizeObserver = OriginalResizeObserver
      vi.restoreAllMocks()
    })

    const resize = (element: Element, width: number) =>
      act(() => {
        callbacks.get(element)?.(
          [
            {
              contentRect: { width: width, height: SCROLL_TAB_LAYOUT_FIXTURES.barHeight },
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver
        )
      })

    const rect = (left: number, width: number) =>
      domRect({ left: left, width: width, top: 0, height: SCROLL_TAB_LAYOUT_FIXTURES.tabHeight })

    interface ScrollableBarOptions {
      count: number
      wrapTabs?: boolean
      widths?: readonly number[]
    }

    function scrollableBarParts() {
      return {
        area: screen.getByTestId('tab-strip-area'),
        content: screen.getByTestId('tab-strip-content'),
        viewport: screen.getByTestId('tab-strip-viewport'),
      }
    }

    function renderBar({ count, wrapTabs = false, widths }: ScrollableBarOptions) {
      const tabWidths = widths ?? Array.from({ length: count }, () => TAB_WIDTH)
      const starts = tabWidths.map((_, tabIndex) =>
        tabWidths.slice(0, tabIndex).reduce((total, width) => total + width, 0)
      )
      const tabs = Array.from({ length: count }, (_, tabIndex) => (
        <button key={tabIndex} type="button">
          Tab {tabIndex + 1}
        </button>
      ))
      render(
        <UnderlineTabBar data-testid="bar" variant="document" scrollable>
          {wrapTabs ? <div style={{ display: 'contents' }}>{tabs}</div> : tabs}
        </UnderlineTabBar>
      )
      const { area, content, viewport } = scrollableBarParts()
      vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(rect(0, VIEWPORT_WIDTH))
      defineScrollMetric(viewport, 'clientWidth', VIEWPORT_WIDTH)
      defineScrollMetric(
        viewport,
        'scrollWidth',
        tabWidths.reduce((total, width) => total + width, 0)
      )
      Array.from({ length: count }, (_, tabIndex) =>
        screen.getByRole('button', { name: `Tab ${tabIndex + 1}` })
      ).forEach((tab, tabIndex) => {
        vi.spyOn(tab, 'getBoundingClientRect').mockImplementation(() =>
          rect(starts[tabIndex] - scroll, tabWidths[tabIndex])
        )
      })
      return { area, content, viewport }
    }

    function scrollTo(viewport: HTMLElement, left: number) {
      scroll = left
      viewport.scrollLeft = left
      fireEvent.scroll(viewport)
    }

    it('marks the bar as overflowing only while its tabs are wider than the strip', () => {
      const { overflowToggle } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content } = renderBar({ count: 1 })
      const bar = screen.getByTestId('bar')

      resize(area, overflowToggle.areaWidth)
      resize(content, overflowToggle.fittingContentWidth)
      expect(bar).not.toHaveAttribute('data-overflowing')
      expect(screen.queryByTestId('tab-strip-scroll-end')).not.toBeInTheDocument()

      resize(content, overflowToggle.overflowingContentWidth)
      expect(bar).toHaveAttribute('data-overflowing', 'true')

      resize(content, overflowToggle.shrunkFittingContentWidth)
      expect(bar).not.toHaveAttribute('data-overflowing')
    })

    it('keeps the selected tab in view when the tabs start to overflow', () => {
      const { selectedTabOverflow } = SCROLL_TAB_LAYOUT_FIXTURES
      render(
        <UnderlineTabBar data-testid="bar" variant="selector" scrollable>
          <button type="button">Result 1</button>
          <button type="button" aria-selected="true">
            Result 2
          </button>
        </UnderlineTabBar>
      )
      const selected = screen.getByRole('button', { name: 'Result 2' })
      const { area, content } = scrollableBarParts()
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      resize(area, selectedTabOverflow.areaWidth)
      resize(content, selectedTabOverflow.contentWidth)
      expect(lastScrollTarget(scrollIntoView)).toBe(selected)
    })

    it('counts hidden tabs on each side and names the chips', () => {
      const { sixTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar({ count: sixTabs.count })
      resize(area, sixTabs.areaWidth)
      resize(content, sixTabs.contentWidth)

      expect(screen.queryByTestId('tab-strip-scroll-start')).not.toBeInTheDocument()
      const end = screen.getByTestId('tab-strip-scroll-end')
      expect(end).toHaveAccessibleName('Scroll tabs right, 4 hidden')
      expect(end).toHaveTextContent('4')
      expect(end).toBeEnabled()

      scrollTo(viewport, sixTabs.middleScrollLeft)
      expect(screen.getByTestId('tab-strip-scroll-start')).toHaveAccessibleName(
        'Scroll tabs left, 3 hidden'
      )
      expect(end).toHaveAccessibleName('Scroll tabs right, 2 hidden')

      scrollTo(viewport, sixTabs.endScrollLeft)
      expect(end).toHaveAccessibleName('Scroll tabs right, no more tabs')
      expect(end).toBeDisabled()
      expect(end).toHaveTextContent('')
    })

    it('looks through display: contents wrappers when counting tabs', () => {
      const { wrappedFourTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content } = renderBar({ count: wrappedFourTabs.count, wrapTabs: true })
      resize(area, wrappedFourTabs.areaWidth)
      resize(content, wrappedFourTabs.contentWidth)
      expect(screen.getByTestId('tab-strip-scroll-end')).toHaveAccessibleName(
        'Scroll tabs right, 2 hidden'
      )
    })

    it('scrolls the next hidden tab into view from each chip', async () => {
      const user = userEvent.setup()
      const { sixTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar({ count: sixTabs.count })
      resize(area, sixTabs.areaWidth)
      resize(content, sixTabs.contentWidth)
      scrollTo(viewport, sixTabs.middleScrollLeft)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 5' }))
      expect(scrollIntoView).toHaveBeenLastCalledWith({
        block: 'nearest',
        inline: 'nearest',
        behavior: 'smooth',
      })

      await user.click(screen.getByTestId('tab-strip-scroll-start'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 3' }))
    })

    it('skips a tab wider than the strip so the chips keep scrolling', async () => {
      const user = userEvent.setup()
      const { wideMiddleTab } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar({
        count: wideMiddleTab.count,
        widths: wideMiddleTab.widths,
      })
      resize(area, wideMiddleTab.areaWidth)
      resize(content, wideMiddleTab.contentWidth)
      scrollTo(viewport, wideMiddleTab.scrollLeft)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 5' }))

      await user.click(screen.getByTestId('tab-strip-scroll-start'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 3' }))
    })

    it('scrolls by the hidden part of an overhanging tab when no other tab follows', async () => {
      const user = userEvent.setup()
      const { overhangingLastTab } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar({
        count: overhangingLastTab.count,
        widths: overhangingLastTab.widths,
      })
      resize(area, overhangingLastTab.areaWidth)
      resize(content, overhangingLastTab.contentWidth)
      const scrollBy = vi.fn()
      viewport.scrollBy = scrollBy
      scrollTo(viewport, overhangingLastTab.scrollLeft)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(scrollBy).toHaveBeenLastCalledWith({
        left: overhangingLastTab.expectedScrollByLeft,
        behavior: 'smooth',
      })

      await user.click(screen.getByTestId('tab-strip-scroll-start'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 1' }))
    })

    it('scrolls back by the hidden start of an overhanging first tab', async () => {
      const user = userEvent.setup()
      const { overhangingFirstTab } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar({
        count: overhangingFirstTab.count,
        widths: overhangingFirstTab.widths,
      })
      resize(area, overhangingFirstTab.areaWidth)
      resize(content, overhangingFirstTab.contentWidth)
      const scrollBy = vi.fn()
      viewport.scrollBy = scrollBy
      scrollTo(viewport, overhangingFirstTab.scrollLeft)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-start'))
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(scrollBy).toHaveBeenLastCalledWith({
        left: overhangingFirstTab.expectedScrollByLeft,
        behavior: 'smooth',
      })

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(lastScrollTarget(scrollIntoView)).toBe(screen.getByRole('button', { name: 'Tab 2' }))
    })

    it('scrolls without animation when reduced motion is preferred', async () => {
      const user = userEvent.setup()
      const { sixTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
      const { area, content } = renderBar({ count: sixTabs.count })
      resize(area, sixTabs.areaWidth)
      resize(content, sixTabs.contentWidth)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(scrollIntoView).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }))
    })

    it('turns a vertical wheel into horizontal scrolling only while the tabs overflow', () => {
      const { wheelScroll } = SCROLL_TAB_LAYOUT_FIXTURES
      const { viewport } = renderBar({ count: wheelScroll.count })
      Object.defineProperty(viewport, 'clientWidth', {
        configurable: true,
        value: wheelScroll.fittingScrollWidth,
      })
      Object.defineProperty(viewport, 'scrollWidth', {
        configurable: true,
        value: wheelScroll.fittingScrollWidth,
      })

      fireEvent.wheel(viewport, { deltaY: wheelScroll.verticalDeltaY })
      expect(viewport.scrollLeft).toBe(0)

      Object.defineProperty(viewport, 'scrollWidth', {
        configurable: true,
        value: wheelScroll.overflowingScrollWidth,
      })
      fireEvent.wheel(viewport, {
        deltaX: wheelScroll.horizontalDeltaX,
        deltaY: wheelScroll.diagonalDeltaY,
      })
      expect(viewport.scrollLeft).toBe(0)

      const notPrevented = fireEvent.wheel(viewport, { deltaY: wheelScroll.verticalDeltaY })
      expect(viewport.scrollLeft).toBe(wheelScroll.verticalDeltaY)
      expect(notPrevented).toBe(false)
    })
  })
})
