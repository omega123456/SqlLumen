import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BlobViewerDialog } from '../../../../components/dialogs/BlobViewerDialog'
import { bytesToBase64 } from '../../../../lib/blob-utils'
import { ipc, expectToast } from '../../../ipc-mock'
import type { BlobValueResponse, BlobEnvelope } from '../../../../types/schema'
import {
  OVER_UPLOAD_CAP_BYTES,
  PNG_B64,
  PNG_BYTES,
  TOO_LARGE_PREVIEW_BYTES,
} from '../BlobViewerDialog.fixtures'
import {
  PLUGIN_DIALOG_OPEN,
  PLUGIN_DIALOG_SAVE,
  cleanUpBlobViewerDialogTest,
  baseProps,
  makeFile,
  setUpBlobViewerDialogTest,
} from './test-helpers'

beforeEach(() => {
  setUpBlobViewerDialogTest()
})
afterEach(() => {
  cleanUpBlobViewerDialogTest()
})

describe('BlobViewerDialog', () => {
  // -- Load from file edge cases --------------------------------------------

  it('does nothing when the load-from-file picker is cancelled', async () => {
    const user = userEvent.setup()
    let openCalled = false
    ipc.override(PLUGIN_DIALOG_OPEN, () => {
      openCalled = true
      return null
    })
    let readCalled = false
    ipc.override('read_file_bytes', () => {
      readCalled = true
      return PNG_B64
    })

    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    await user.click(screen.getByTestId('blob-load-file'))

    await waitFor(() => expect(openCalled).toBe(true))
    expect(readCalled).toBe(false)
    expect(screen.getByTestId('blob-empty-state')).toBeInTheDocument()
  })

  it('rejects a loaded file that exceeds the 10 MB cap', async () => {
    const user = userEvent.setup()
    ipc.override(PLUGIN_DIALOG_OPEN, () => '/tmp/big.bin')
    const overCap = bytesToBase64(new Uint8Array(OVER_UPLOAD_CAP_BYTES))
    ipc.override('read_file_bytes', () => overCap)

    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    await user.click(screen.getByTestId('blob-load-file'))

    await expectToast('error', 'too large')
    await waitFor(() => expect(screen.getByTestId('blob-empty-state')).toBeInTheDocument())
  })

  it('toasts when reading the loaded file fails', async () => {
    const user = userEvent.setup()
    ipc.override(PLUGIN_DIALOG_OPEN, () => '/tmp/x')
    ipc.override('read_file_bytes', () => {
      throw new Error('io fail')
    })

    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    await user.click(screen.getByTestId('blob-load-file'))

    await expectToast('error', 'io fail')
  })

  it('closes without applying when the working value is tooLarge', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onApply = vi.fn()
    const loader = vi.fn(async (): Promise<BlobValueResponse> => ({
      base64: null,
      byteLength: TOO_LARGE_PREVIEW_BYTES,
      tooLarge: true,
    }))
    render(<BlobViewerDialog {...baseProps} onClose={onClose} onApply={onApply} loader={loader} />)

    await screen.findByTestId('blob-too-large-content')
    await user.click(screen.getByTestId('blob-apply'))

    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('does nothing when the save-to-file picker is cancelled', async () => {
    const user = userEvent.setup()
    let saveCalled = false
    ipc.override(PLUGIN_DIALOG_SAVE, () => {
      saveCalled = true
      return null
    })
    let writeCalled = false
    ipc.override('write_file_bytes', () => {
      writeCalled = true
      return null
    })

    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />)
    await user.click(await screen.findByTestId('blob-save-file'))

    await waitFor(() => expect(saveCalled).toBe(true))
    expect(writeCalled).toBe(false)
  })

  it('toasts when writing the saved file fails', async () => {
    const user = userEvent.setup()
    ipc.override(PLUGIN_DIALOG_SAVE, () => '/tmp/out')
    ipc.override('write_file_bytes', () => {
      throw new Error('disk full')
    })

    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />)
    await user.click(await screen.findByTestId('blob-save-file'))

    await expectToast('error', 'disk full')
  })

  it('accepts a dropped file and applies its bytes', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(envelope: BlobEnvelope) => void>()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64="" />)

    const root = screen.getByTestId('blob-viewer-root')
    const file = makeFile('x.png', PNG_BYTES)

    fireEvent.dragEnter(root, { dataTransfer: { files: [file] } })
    fireEvent.dragOver(root, { dataTransfer: { files: [file] } })
    fireEvent.drop(root, { dataTransfer: { files: [file] } })

    expect(await screen.findByTestId('blob-image')).toBeInTheDocument()
    await user.click(screen.getByTestId('blob-apply'))

    const envelope = onApply.mock.calls[0][0]
    expect(envelope.kind).toBe('bytes')
    expect(envelope.base64).toBe(PNG_B64)
  })

  it('rejects a dropped file over the 10 MB cap', async () => {
    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    const root = screen.getByTestId('blob-viewer-root')
    const file = makeFile('big.bin', new Uint8Array(OVER_UPLOAD_CAP_BYTES))

    fireEvent.drop(root, { dataTransfer: { files: [file] } })

    await expectToast('error', 'too large')
    await waitFor(() => expect(screen.getByTestId('blob-empty-state')).toBeInTheDocument())
  })

  it('toasts when a dropped file cannot be read', async () => {
    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    const root = screen.getByTestId('blob-viewer-root')
    const file = new File([new Uint8Array([1])], 'bad.bin')
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => {
        throw new Error('read fail')
      },
    })

    fireEvent.drop(root, { dataTransfer: { files: [file] } })

    await expectToast('error', 'read fail')
  })

  it('clears the drag overlay across nested drag enter/leave events', async () => {
    render(<BlobViewerDialog {...baseProps} initialBase64="" />)
    const root = screen.getByTestId('blob-viewer-root')

    fireEvent.dragEnter(root)
    fireEvent.dragEnter(root)
    expect(await screen.findByTestId('blob-drop-overlay')).toBeInTheDocument()

    // First leave decrements but stays dragging.
    fireEvent.dragLeave(root)
    expect(screen.getByTestId('blob-drop-overlay')).toBeInTheDocument()

    // Second leave clears the overlay.
    fireEvent.dragLeave(root)
    await waitFor(() => expect(screen.queryByTestId('blob-drop-overlay')).not.toBeInTheDocument())
  })

  // -- ESC / close during drag ----------------------------------------------

  it('first close cancels the drag overlay, second close invokes onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<BlobViewerDialog {...baseProps} onClose={onClose} initialBase64="" />)

    const root = screen.getByTestId('blob-viewer-root')
    fireEvent.dragEnter(root)
    expect(await screen.findByTestId('blob-drop-overlay')).toBeInTheDocument()

    // First close only cancels the drag.
    await user.click(screen.getByTestId('blob-close'))
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByTestId('blob-drop-overlay')).not.toBeInTheDocument())

    await user.click(screen.getByTestId('blob-close'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
  })
})
