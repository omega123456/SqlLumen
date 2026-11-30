import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import { ColorPickerPopover } from '../../../../components/connections-page/profile/ColorPickerPopover'
import { requireDefined } from '../../../helpers/assertion-utils'
import { domRect } from '../../../helpers/dom-test-utils'
import { BOTTOM_EDGE_SWATCH_RECT, VIEWPORT_HEIGHT_PX } from './ColorPickerPopover.fixtures'

describe('ColorPickerPopover', () => {
  it('should flip popover upward when near the bottom of the viewport', async () => {
    const user = userEvent.setup()

    render(<ColorPickerPopover color="#ff0000" onChange={() => {}} />)

    const swatch = screen.getByRole('button', { name: 'Choose color' })

    vi.spyOn(swatch, 'getBoundingClientRect').mockReturnValue(domRect(BOTTOM_EDGE_SWATCH_RECT))

    Object.defineProperty(window, 'innerHeight', { value: VIEWPORT_HEIGHT_PX, writable: true })

    await user.click(swatch)

    const popover = screen.getByTestId('color-picker-popover')

    const hasUpwardFlip =
      popover.getAttribute('data-placement') === 'top' || popover.style.bottom !== ''

    expect(hasUpwardFlip).toBe(true)
  })

  it('should render popover in a portal (outside wrapper) to avoid overflow:hidden clipping', async () => {
    const user = userEvent.setup()

    const { container } = render(
      <div style={{ overflow: 'hidden', position: 'relative', height: '200px' }}>
        <ColorPickerPopover color="#ff0000" onChange={() => {}} />
      </div>
    )

    const swatch = screen.getByRole('button', { name: 'Choose color' })
    await user.click(swatch)

    const popover = screen.getByTestId('color-picker-popover')

    const overflowContainer = requireDefined(container.firstElementChild, 'overflow container')
    const isInsideOverflowContainer = overflowContainer.contains(popover)

    expect(isInsideOverflowContainer).toBe(false)
  })

  it('should portal into the nearest dialog element instead of document.body when inside a dialog', async () => {
    const user = userEvent.setup()

    render(
      <dialog open data-testid="test-dialog">
        <div className="dialog-content">
          <ColorPickerPopover color="#ff0000" onChange={() => {}} />
        </div>
      </dialog>
    )

    const swatch = screen.getByRole('button', { name: 'Choose color' })
    await user.click(swatch)

    const popover = screen.getByTestId('color-picker-popover')
    const dialog = screen.getByTestId('test-dialog')

    // A modal <dialog> sits in the browser top layer, so a popover portaled to body renders behind it
    expect(dialog.contains(popover)).toBe(true)
  })
})
