import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { dispatchAuxClick } from '../../helpers/dispatch-aux-click'
import userEvent from '@testing-library/user-event'
import { UnderlineTabBar, UnderlineTab } from '../../../components/common/UnderlineTabs'
import { requireDefined } from '../../helpers/assertion-utils'
import { defineScrollMetric, domRect } from '../../helpers/dom-test-utils'
import { SCROLL_TAB_LAYOUT_FIXTURES } from './UnderlineTabs.fixtures'

function lastScrollTarget(scrollSpy: { mock: { contexts: unknown[] } }): unknown {
  return scrollSpy.mock.contexts[scrollSpy.mock.contexts.length - 1]
}

describe('UnderlineTabs', () => {
  it('renders simple tab and toggles data-active', () => {
    const { rerender } = render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="t1" active={false} onClick={() => {}}>
          One
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const btn = screen.getByTestId('t1')
    expect(btn).not.toHaveAttribute('data-active')
    expect(btn).toHaveTextContent('One')

    rerender(
      <UnderlineTabBar>
        <UnderlineTab data-testid="t1" active onClick={() => {}}>
          One
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('t1')).toHaveAttribute('data-active')
  })

  it('renders split tab with suffix and marks active on cell', () => {
    render(
      <UnderlineTabBar>
        <UnderlineTab
          active
          data-testid="cell"
          onSelect={() => {}}
          prefix={<span data-testid="pfx">•</span>}
          suffix={
            <button type="button" aria-label="Close">
              ×
            </button>
          }
        >
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    expect(screen.getByTestId('cell')).toHaveAttribute('data-active')
    expect(screen.getByTestId('pfx')).toBeInTheDocument()
    expect(screen.getByLabelText('Close')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Label/ })).toBeInTheDocument()
  })

  it('renders a prefix before the tabs and the suffix after them', () => {
    const { rerender } = render(
      <UnderlineTabBar
        data-testid="wrap"
        variant="document"
        prefix={<span data-testid="pre">P</span>}
        suffix={<span data-testid="suf">S</span>}
      >
        <UnderlineTab data-testid="tab" onClick={() => {}}>
          A
        </UnderlineTab>
      </UnderlineTabBar>
    )
    const wrap = screen.getByTestId('wrap')
    const tab = screen.getByTestId('tab')
    expect(wrap.firstElementChild).toBe(screen.getByTestId('pre'))
    expect(screen.getByTestId('pre').compareDocumentPosition(tab)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(tab.compareDocumentPosition(screen.getByTestId('suf'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )

    rerender(
      <UnderlineTabBar data-testid="wrap" prefix={<span data-testid="pre">P</span>}>
        <UnderlineTab data-testid="tab" onClick={() => {}}>
          A
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('wrap').firstElementChild).toBe(screen.getByTestId('pre'))
  })

  it('renders a prefix before the scroll area of scrollable bars', () => {
    render(
      <UnderlineTabBar data-testid="wrap" scrollable prefix={<span data-testid="pre">P</span>}>
        <UnderlineTab onClick={() => {}}>A</UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('wrap').firstElementChild).toBe(screen.getByTestId('pre'))
  })

  it('marks the selected tab with aria-selected on its focusable control', () => {
    render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="simple-on" active onClick={() => {}}>
          On
        </UnderlineTab>
        <UnderlineTab data-testid="simple-off" onClick={() => {}}>
          Off
        </UnderlineTab>
        <UnderlineTab active onSelect={() => {}} suffix={<span>x</span>}>
          Split on
        </UnderlineTab>
        <UnderlineTab onSelect={() => {}} suffix={<span>x</span>}>
          Split off
        </UnderlineTab>
      </UnderlineTabBar>
    )
    expect(screen.getByTestId('simple-on')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('simple-off')).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('button', { name: 'Split on' })).toHaveAttribute(
      'aria-selected',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Split off' })).toHaveAttribute(
      'aria-selected',
      'false'
    )
  })

  it('invokes onClick for simple and onSelect for split label', async () => {
    const user = userEvent.setup()
    const onSimple = vi.fn()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onClick={onSimple}>A</UnderlineTab>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          B
        </UnderlineTab>
      </UnderlineTabBar>
    )

    await user.click(screen.getByRole('button', { name: 'A' }))
    expect(onSimple).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))

    await user.click(screen.getByRole('button', { name: 'B' }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('invokes onSelect via Enter and Space key on split tab label', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const labelButton = screen.getByRole('button', { name: 'Label' })
    labelButton.focus()

    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledExactlyOnceWith()

    await user.keyboard('{ }')
    expect(onSelect.mock.calls).toEqual([[], []])
  })

  it('does not invoke onSelect for non-Enter/Space keys on split tab', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab onSelect={onSelect} suffix={<span />}>
          Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    const labelButton = screen.getByRole('button', { name: 'Label' })
    labelButton.focus()

    await user.keyboard('{Tab}')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('invokes onAuxClick for simple and split tab cell', () => {
    const onAuxSimple = vi.fn()
    const onAuxSplit = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab data-testid="simple" onClick={() => {}} onAuxClick={onAuxSimple}>
          A
        </UnderlineTab>
        <UnderlineTab
          data-testid="split-cell"
          onSelect={() => {}}
          onAuxClick={onAuxSplit}
          suffix={<span />}
        >
          B
        </UnderlineTab>
      </UnderlineTabBar>
    )

    dispatchAuxClick(screen.getByTestId('simple'))
    expect(onAuxSimple).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'auxclick' })
    )

    dispatchAuxClick(screen.getByTestId('split-cell'))
    expect(onAuxSplit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'auxclick' })
    )
  })

  it('starts split-tab drag from label surface using outer draggable container', () => {
    const onDragStart = vi.fn()

    render(
      <UnderlineTabBar>
        <UnderlineTab
          data-testid="split-cell"
          onSelect={() => {}}
          onDragStart={onDragStart}
          draggable
          suffix={<span>suffix</span>}
        >
          Drag Label
        </UnderlineTab>
      </UnderlineTabBar>
    )

    fireEvent.dragStart(screen.getByRole('button', { name: 'Drag Label' }))
    expect(onDragStart).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'dragstart' })
    )
  })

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
          [{ contentRect: { width: width, height: 38 } } as ResizeObserverEntry],
          {} as ResizeObserver
        )
      })

    const rect = (left: number, width: number) =>
      domRect({ left: left, width: width, top: 0, height: 32 })

    function renderBar(count: number, wrapTabs = false, widths?: readonly number[]) {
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
      const first = screen.getByRole('button', { name: 'Tab 1' })
      const firstParent = requireDefined(first.parentElement, 'tab parent')
      const content = wrapTabs
        ? requireDefined(firstParent.parentElement, 'wrapped tab content')
        : firstParent
      const viewport = requireDefined(content.parentElement, 'tab viewport')
      const area = requireDefined(viewport.parentElement, 'tab area')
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
      const { area, content } = renderBar(1)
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
      const content = requireDefined(selected.parentElement, 'selected tab content')
      const viewport = requireDefined(content.parentElement, 'selected tab viewport')
      const area = requireDefined(viewport.parentElement, 'selected tab area')
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      resize(area, selectedTabOverflow.areaWidth)
      resize(content, selectedTabOverflow.contentWidth)
      expect(lastScrollTarget(scrollIntoView)).toBe(selected)
    })

    it('counts hidden tabs on each side and names the chips', () => {
      const { sixTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar(sixTabs.count)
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
      const { area, content } = renderBar(wrappedFourTabs.count, true)
      resize(area, wrappedFourTabs.areaWidth)
      resize(content, wrappedFourTabs.contentWidth)
      expect(screen.getByTestId('tab-strip-scroll-end')).toHaveAccessibleName(
        'Scroll tabs right, 2 hidden'
      )
    })

    it('scrolls the next hidden tab into view from each chip', async () => {
      const user = userEvent.setup()
      const { sixTabs } = SCROLL_TAB_LAYOUT_FIXTURES
      const { area, content, viewport } = renderBar(sixTabs.count)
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
      const { area, content, viewport } = renderBar(
        wideMiddleTab.count,
        false,
        wideMiddleTab.widths
      )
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
      const { area, content, viewport } = renderBar(
        overhangingLastTab.count,
        false,
        overhangingLastTab.widths
      )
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
      const { area, content, viewport } = renderBar(
        overhangingFirstTab.count,
        false,
        overhangingFirstTab.widths
      )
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
      const { area, content } = renderBar(sixTabs.count)
      resize(area, sixTabs.areaWidth)
      resize(content, sixTabs.contentWidth)
      const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView')

      await user.click(screen.getByTestId('tab-strip-scroll-end'))
      expect(scrollIntoView).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }))
    })

    it('turns a vertical wheel into horizontal scrolling only while the tabs overflow', () => {
      const { wheelScroll } = SCROLL_TAB_LAYOUT_FIXTURES
      const { viewport } = renderBar(wheelScroll.count)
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
