import { vi } from 'vitest'
import * as useElementSizeModule from '../../hooks/use-element-size'

const GLIDE_TEST_VIEWPORT_WIDTH_PX = 400
const GLIDE_TEST_VIEWPORT_HEIGHT_PX = 300

export const GLIDE_TEST_VIEWPORT = {
  width: GLIDE_TEST_VIEWPORT_WIDTH_PX,
  height: GLIDE_TEST_VIEWPORT_HEIGHT_PX,
}

const GLIDE_PORTAL_ID = 'portal'

function viewportResizeEntry(target: Element): ResizeObserverEntry {
  return {
    target: target,
    contentRect: new DOMRect(0, 0, GLIDE_TEST_VIEWPORT.width, GLIDE_TEST_VIEWPORT.height),
    borderBoxSize: [],
    contentBoxSize: [],
    devicePixelContentBoxSize: [],
  }
}

class ViewportResizeObserver implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}

  observe(target: Element): void {
    this.callback([viewportResizeEntry(target)], this)
  }

  unobserve(): void {}

  disconnect(): void {}
}

export function installGlideTestViewport(): void {
  vi.stubGlobal('ResizeObserver', ViewportResizeObserver)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(GLIDE_TEST_VIEWPORT.width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(GLIDE_TEST_VIEWPORT.height)
  vi.spyOn(useElementSizeModule, 'useElementSize').mockReturnValue(GLIDE_TEST_VIEWPORT)
}

export function mountGlidePortal(): HTMLElement {
  const portal = document.createElement('div')
  portal.id = GLIDE_PORTAL_ID
  document.body.appendChild(portal)
  return portal
}

export function removeGlidePortal(): void {
  document.getElementById(GLIDE_PORTAL_ID)?.remove()
}

export function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: 'left',
    fillText: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  } as unknown as CanvasRenderingContext2D
}
