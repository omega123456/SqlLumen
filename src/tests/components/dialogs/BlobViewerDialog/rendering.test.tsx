import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BlobViewerDialog } from '../../../../components/dialogs/BlobViewerDialog'
import { bytesToBase64, formatBytes } from '../../../../lib/blob-utils'
import {
  HEX_PREVIEW_BYTE_LIMIT,
  TEXT_PREVIEW_BYTE_LIMIT,
} from '../../../../components/dialogs/blob-viewer-dialog/blob-working-value'
import type { BlobValueResponse } from '../../../../types/schema'
import {
  LAST_LARGE_HEX_PREVIEW_ROW,
  PNG_B64,
  PNG_BYTES,
  PNG_WITH_DIMS_B64,
  TOO_LARGE_PREVIEW_BYTES,
} from './BlobViewerDialog.fixtures'
import {
  TEXT_BYTES,
  LOWERCASE_A_BYTE,
  TEXT_B64,
  bytesResponse,
  cleanUpBlobViewerDialogTest,
  controlPreviewFrames,
  baseProps,
  setUpBlobViewerDialogTest,
} from './test-helpers'

beforeEach(() => {
  setUpBlobViewerDialogTest()
})
afterEach(() => {
  cleanUpBlobViewerDialogTest()
})

describe('BlobViewerDialog', () => {
  it('renders nothing when closed', () => {
    render(<BlobViewerDialog {...baseProps} isOpen={false} initialBase64={TEXT_B64} />)
    expect(screen.queryByTestId('blob-viewer-root')).not.toBeInTheDocument()
  })

  it('lazily fetches bytes via loader and renders the image tab', async () => {
    const loader = vi.fn(async () => bytesResponse(PNG_B64, PNG_BYTES.length))
    render(<BlobViewerDialog {...baseProps} loader={loader} />)
    await waitFor(() => expect(loader).toHaveBeenCalledExactlyOnceWith())
    expect(await screen.findByTestId('blob-image')).toBeInTheDocument()
  })

  it('switches between Image, Text, and Hex tabs', async () => {
    const user = userEvent.setup()
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={TEXT_B64} />)

    expect(await screen.findByTestId('blob-not-image')).toBeInTheDocument()

    await user.click(screen.getByTestId('blob-tab-text'))
    await waitFor(() => expect(screen.getByTestId('blob-text')).toHaveTextContent('hello world'))

    await user.click(screen.getByTestId('blob-tab-hex'))
    const hex = screen.getByTestId('blob-hex')
    await waitFor(() => expect(hex).toHaveTextContent('68 65 6c 6c 6f'))
    expect(screen.queryByTestId('blob-preview-truncated')).not.toBeInTheDocument()
  })

  it('switches to Text and Hex at once and reveals the first bytes of a large value while loading', async () => {
    const frames = controlPreviewFrames()
    const user = userEvent.setup()
    const largeBytes = new Uint8Array(TEXT_PREVIEW_BYTE_LIMIT + 1).fill(LOWERCASE_A_BYTE)
    render(
      <BlobViewerDialog {...baseProps} mode="view" initialBase64={bytesToBase64(largeBytes)} />
    )
    await screen.findByTestId('blob-not-image')

    await user.click(screen.getByTestId('blob-tab-text'))
    expect(screen.getByTestId('blob-tab-text')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('blob-preview-loading')).toBeInTheDocument()
    act(frames.advance)
    expect(screen.getByTestId('blob-text')).toHaveTextContent('a')
    expect(screen.getByTestId('blob-preview-loading')).toBeInTheDocument()

    act(frames.finish)
    expect(screen.queryByTestId('blob-preview-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('blob-text')).toHaveTextContent('a'.repeat(TEXT_PREVIEW_BYTE_LIMIT))
    expect(screen.getByTestId('blob-preview-truncated')).toHaveTextContent(
      `Showing the first ${formatBytes(TEXT_PREVIEW_BYTE_LIMIT)} of ${formatBytes(largeBytes.length)}`
    )

    await user.click(screen.getByTestId('blob-tab-hex'))
    expect(screen.getByTestId('blob-tab-hex')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('blob-preview-loading')).toBeInTheDocument()

    act(frames.finish)
    expect(screen.queryByTestId('blob-preview-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('blob-hex').lastElementChild).toHaveTextContent(
      LAST_LARGE_HEX_PREVIEW_ROW
    )
    expect(screen.getByTestId('blob-preview-truncated')).toHaveTextContent(
      `Showing the first ${formatBytes(HEX_PREVIEW_BYTE_LIMIT)}`
    )
  })

  it('renders a valid image for image bytes and not-an-image otherwise', async () => {
    const { unmount } = render(
      <BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />
    )
    expect(await screen.findByTestId('blob-image')).toBeInTheDocument()
    unmount()

    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={TEXT_B64} />)
    expect(await screen.findByTestId('blob-not-image')).toBeInTheDocument()
  })

  it('shows the warning-tinted size chip and in-panel warning when tooLarge', async () => {
    const loader = vi.fn(async (): Promise<BlobValueResponse> => ({
      base64: null,
      byteLength: TOO_LARGE_PREVIEW_BYTES,
      tooLarge: true,
    }))
    render(<BlobViewerDialog {...baseProps} loader={loader} />)
    const sizeChip = await screen.findByTestId('blob-chip-size')
    expect(sizeChip).toHaveAttribute('role', 'alert')
    expect(screen.getByTestId('blob-too-large-content')).toHaveTextContent('Preview limit reached')
    expect(screen.getByTestId('blob-save-file')).toBeDisabled()
  })

  it('renders the chip row with type, size, and image dimensions', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />)
    await screen.findByTestId('blob-image')

    expect(screen.getByTestId('blob-chip-type')).toHaveTextContent('PNG image')
    expect(screen.getByTestId('blob-chip-size')).toHaveTextContent(formatBytes(PNG_BYTES.length))
  })

  it('shows the dimensions chip for a parseable image', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_WITH_DIMS_B64} />)
    await screen.findByTestId('blob-image')
    expect(await screen.findByTestId('blob-chip-dimensions')).toHaveTextContent('2 × 3')
  })

  it('omits the chip row for NULL values', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={null} />)
    await screen.findByTestId('blob-null-state')
    expect(screen.queryByTestId('blob-chip-row')).not.toBeInTheDocument()
  })

  it('renders the NULL state for a null value', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={null} />)
    expect(await screen.findByTestId('blob-null-state')).toHaveTextContent('NULL value')
  })

  it('renders the empty state for zero-length bytes', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64="" />)
    expect(await screen.findByTestId('blob-empty-state')).toHaveTextContent('Empty')
  })

  it('shows the Binary type chip for zero-length bytes', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64="" />)

    expect(await screen.findByTestId('blob-empty-state')).toBeInTheDocument()
    expect(screen.getByTestId('blob-chip-type')).toHaveTextContent('Binary')
    expect(screen.getByTestId('blob-chip-size')).toHaveTextContent('0 B')
  })

  it('shows a loading skeleton while the loader is pending', async () => {
    let resolveLoader: ((response: BlobValueResponse) => void) | undefined
    const loader = vi.fn(
      () =>
        new Promise<BlobValueResponse>((resolve) => {
          resolveLoader = resolve
        })
    )
    render(<BlobViewerDialog {...baseProps} loader={loader} />)
    expect(await screen.findByTestId('blob-loading')).toBeInTheDocument()
    resolveLoader?.(bytesResponse(TEXT_B64, TEXT_BYTES.length))
    await waitFor(() => expect(screen.queryByTestId('blob-loading')).not.toBeInTheDocument())
  })

  it('exposes tab roles and tabpanel wiring', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={TEXT_B64} />)
    await screen.findByTestId('blob-not-image')

    const tablist = screen.getByRole('tablist')
    expect(tablist).toBeInTheDocument()
    const imageTab = screen.getByTestId('blob-tab-image')
    expect(imageTab).toHaveAttribute('role', 'tab')
    expect(imageTab).toHaveAttribute('aria-selected', 'true')
    expect(imageTab).toHaveAttribute('aria-controls', 'blob-panel-image')
    expect(screen.getByTestId('blob-panel')).toHaveAttribute('aria-labelledby', 'blob-tab-image')
  })

  it('cycles tabs with arrow keys (wrapping both directions)', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={TEXT_B64} />)
    const imageTab = await screen.findByTestId('blob-tab-image')

    fireEvent.keyDown(imageTab, { key: 'ArrowRight' })
    expect(screen.getByTestId('blob-tab-text')).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(screen.getByTestId('blob-tab-text'), { key: 'ArrowRight' })
    expect(screen.getByTestId('blob-tab-hex')).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(screen.getByTestId('blob-tab-hex'), { key: 'ArrowRight' })
    expect(screen.getByTestId('blob-tab-image')).toHaveAttribute('aria-selected', 'true')

    fireEvent.keyDown(screen.getByTestId('blob-tab-image'), { key: 'ArrowLeft' })
    expect(screen.getByTestId('blob-tab-hex')).toHaveAttribute('aria-selected', 'true')
  })
})
