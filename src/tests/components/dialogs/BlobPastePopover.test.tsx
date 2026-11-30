import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useRef } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BlobPastePopover } from '../../../components/dialogs/BlobPastePopover'
import { bytesToBase64 } from '../../../lib/blob-utils'
import { domRect } from '../../helpers/dom-test-utils'
import { PASTE_ANCHOR_RECT, PASTE_POPOVER_RECT } from './BlobPastePopover.fixtures'

const TEXT_BYTES = new TextEncoder().encode('hello world')
const TEXT_B64 = bytesToBase64(TEXT_BYTES)
const HI_BYTES = new TextEncoder().encode('hi')
const SHORT_VIEWPORT_HEIGHT_PX = 260

interface AnchoredPopoverHarnessProps {
  isOpen: boolean
  onClose?: () => void
  onApply?: (bytes: Uint8Array) => void
  onError?: (msg: string) => void
}

function AnchoredPopoverHarness({
  isOpen,
  onClose,
  onApply,
  onError,
}: AnchoredPopoverHarnessProps) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  return (
    <div>
      <button ref={anchorRef} type="button" data-testid="anchor">
        Paste
      </button>
      <BlobPastePopover
        isOpen={isOpen}
        onClose={onClose ?? (() => {})}
        onApply={onApply ?? (() => {})}
        onError={onError ?? (() => {})}
        anchorRef={anchorRef}
      />
    </div>
  )
}

beforeEach(() => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0)
    return 0
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const testId = this.getAttribute('data-testid')
    if (testId === 'anchor') {
      return domRect(PASTE_ANCHOR_RECT)
    }
    if (testId === 'blob-paste-popover') {
      return domRect(PASTE_POPOVER_RECT)
    }
    return domRect()
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('BlobPastePopover', () => {
  it('renders when open and is hidden when closed', () => {
    const { rerender } = render(<AnchoredPopoverHarness isOpen={false} />)
    expect(screen.queryByTestId('blob-paste-popover')).not.toBeInTheDocument()

    rerender(<AnchoredPopoverHarness isOpen={true} />)
    expect(screen.getByTestId('blob-paste-popover')).toBeInTheDocument()
  })

  it('focuses the textarea when opened', async () => {
    render(<AnchoredPopoverHarness isOpen={true} />)
    await waitFor(() => expect(screen.getByTestId('blob-paste-input')).toHaveFocus())
  })

  it('closes on Escape and returns focus to the anchor', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<AnchoredPopoverHarness isOpen={true} onClose={onClose} />)

    await waitFor(() => expect(screen.getByTestId('blob-paste-input')).toHaveFocus())
    await user.keyboard('{Escape}')

    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    expect(screen.getByTestId('anchor')).toHaveFocus()
  })

  it('cycles focus forward with Tab inside the popover', async () => {
    const user = userEvent.setup()
    render(<AnchoredPopoverHarness isOpen={true} />)

    const input = screen.getByTestId('blob-paste-input')
    const apply = screen.getByTestId('blob-paste-apply')

    await waitFor(() => expect(input).toHaveFocus())
    await user.tab()
    expect(apply).toHaveFocus()

    await user.tab()
    expect(input).toHaveFocus()
  })

  it('cycles focus backward with Shift+Tab inside the popover', async () => {
    const user = userEvent.setup()
    render(<AnchoredPopoverHarness isOpen={true} />)

    const input = screen.getByTestId('blob-paste-input')
    const apply = screen.getByTestId('blob-paste-apply')

    await waitFor(() => expect(input).toHaveFocus())
    await user.tab()
    expect(apply).toHaveFocus()

    await user.tab({ shift: true })
    expect(input).toHaveFocus()

    await user.tab({ shift: true })
    expect(apply).toHaveFocus()
  })

  it('closes on outside-click', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<AnchoredPopoverHarness isOpen={true} onClose={onClose} />)

    await user.click(document.body)
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
  })

  it('does not close when clicking inside the popover', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<AnchoredPopoverHarness isOpen={true} onClose={onClose} />)

    await user.click(screen.getByTestId('blob-paste-input'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('applies bytes for valid base64 and closes', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(bytes: Uint8Array) => void>()
    const onClose = vi.fn()
    render(<AnchoredPopoverHarness isOpen={true} onApply={onApply} onClose={onClose} />)

    await user.type(screen.getByTestId('blob-paste-input'), TEXT_B64)
    await user.click(screen.getByTestId('blob-paste-apply'))

    expect(onApply.mock.calls.map(([bytes]) => bytesToBase64(bytes))).toEqual([TEXT_B64])
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    expect(screen.getByTestId('anchor')).toHaveFocus()
  })

  it('applies bytes for valid hex', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(bytes: Uint8Array) => void>()
    render(<AnchoredPopoverHarness isOpen={true} onApply={onApply} />)

    await user.type(screen.getByTestId('blob-paste-input'), '68 69')
    await user.click(screen.getByTestId('blob-paste-apply'))

    expect(onApply.mock.calls.map(([bytes]) => bytesToBase64(bytes))).toEqual([
      bytesToBase64(HI_BYTES),
    ])
  })

  it('reports an error and stays open for invalid paste', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn()
    const onError = vi.fn()
    const onClose = vi.fn()
    render(
      <AnchoredPopoverHarness isOpen={true} onApply={onApply} onError={onError} onClose={onClose} />
    )

    await user.type(screen.getByTestId('blob-paste-input'), '!!! not valid @@@')
    await user.click(screen.getByTestId('blob-paste-apply'))

    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(String))
    expect(onApply).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('blob-paste-popover')).toBeInTheDocument()
  })

  it('flips above the anchor when there is not enough space below', async () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(SHORT_VIEWPORT_HEIGHT_PX)
    render(<AnchoredPopoverHarness isOpen={true} />)

    await waitFor(() =>
      expect(screen.getByTestId('blob-paste-popover')).toHaveAttribute('data-placement', 'above')
    )
  })

  it('keeps the arrow placement metadata in sync with the rendered position', async () => {
    render(<AnchoredPopoverHarness isOpen={true} />)

    await waitFor(() =>
      expect(screen.getByTestId('blob-paste-popover')).toHaveAttribute('data-placement', 'below')
    )
  })
})
