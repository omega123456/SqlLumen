import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BlobViewerDialog } from '../../../../components/dialogs/BlobViewerDialog'
import { ipc, expectToast } from '../../../ipc-mock'
import type { BlobValueResponse, BlobEnvelope } from '../../../../types/schema'
import { HI_B64, PNG_B64 } from '../BlobViewerDialog.fixtures'
import {
  PLUGIN_DIALOG_OPEN,
  PLUGIN_DIALOG_SAVE,
  TEXT_B64,
  cleanUpBlobViewerDialogTest,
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
  it('pastes base64 and applies a bytes envelope', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(envelope: BlobEnvelope) => void>()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64="" />)

    await user.click(screen.getByTestId('blob-paste-toggle'))
    await user.type(screen.getByTestId('blob-paste-input'), TEXT_B64)
    await user.click(screen.getByTestId('blob-paste-apply'))
    await user.click(screen.getByTestId('blob-apply'))

    const envelope = onApply.mock.calls[0][0]
    expect(envelope.kind).toBe('bytes')
    expect(envelope.base64).toBe(TEXT_B64)
  })

  it('pastes hex and applies a bytes envelope', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(envelope: BlobEnvelope) => void>()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64="" />)

    await user.click(screen.getByTestId('blob-paste-toggle'))
    // 'hi' = 68 69
    await user.type(screen.getByTestId('blob-paste-input'), '68 69')
    await user.click(screen.getByTestId('blob-paste-apply'))
    await user.click(screen.getByTestId('blob-apply'))

    const envelope = onApply.mock.calls[0][0]
    expect(envelope.kind).toBe('bytes')
    expect(envelope.base64).toBe(HI_B64)
  })

  it('Set NULL applies a null envelope', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64={TEXT_B64} />)

    await user.click(screen.getByTestId('blob-set-null'))
    await user.click(screen.getByTestId('blob-apply'))

    expect(onApply).toHaveBeenCalledWith({ __sqllumen_blob__: true, kind: 'null' })
  })

  it('Clear applies an empty envelope', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64={TEXT_B64} />)

    await user.click(screen.getByTestId('blob-clear'))
    await user.click(screen.getByTestId('blob-apply'))

    expect(onApply).toHaveBeenCalledWith({ __sqllumen_blob__: true, kind: 'empty' })
  })

  it('Load from file reads bytes and applies a bytes envelope', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn<(envelope: BlobEnvelope) => void>()
    ipc.override(PLUGIN_DIALOG_OPEN, () => '/tmp/pic.png')
    ipc.override('read_file_bytes', () => PNG_B64)

    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64="" />)
    await user.click(screen.getByTestId('blob-load-file'))
    await waitFor(() => expect(screen.getByTestId('blob-image')).toBeInTheDocument())
    await user.click(screen.getByTestId('blob-apply'))

    const envelope = onApply.mock.calls[0][0]
    expect(envelope.kind).toBe('bytes')
    expect(envelope.base64).toBe(PNG_B64)
  })

  it('Save to file seeds the detected extension and writes bytes', async () => {
    const user = userEvent.setup()
    const saveOptions: Array<{ defaultPath?: string }> = []
    ipc.overrideArgs<{ options: { defaultPath?: string } }>(PLUGIN_DIALOG_SAVE, (args) => {
      if (args) {
        saveOptions.push(args.options)
      }
      return '/tmp/out.png'
    })
    const writeCalls: unknown[] = []
    ipc.overridePayload('write_file_bytes', (args) => {
      writeCalls.push(args)
      return null
    })

    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />)
    await user.click(await screen.findByTestId('blob-save-file'))

    await waitFor(() =>
      expect(saveOptions).toEqual([expect.objectContaining({ defaultPath: 'photo.png' })])
    )
    await waitFor(() =>
      expect(writeCalls).toEqual([
        expect.objectContaining({ path: '/tmp/out.png', base64: PNG_B64 }),
      ])
    )
  })

  it('view mode hides edit controls and shows only Close', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64={PNG_B64} />)
    await screen.findByTestId('blob-image')

    expect(screen.queryByTestId('blob-action-bar')).not.toBeInTheDocument()
    expect(screen.queryByTestId('blob-set-null')).not.toBeInTheDocument()
    expect(screen.queryByTestId('blob-apply')).not.toBeInTheDocument()
    expect(screen.queryByTestId('blob-cancel')).not.toBeInTheDocument()
    // View mode: header close + footer Close, no edit toolbar.
    expect(screen.getByTestId('blob-close')).toBeInTheDocument()
    expect(screen.getByTestId('blob-close')).toHaveAttribute('title', 'Close')
    expect(screen.getByTestId('blob-close-footer')).toBeInTheDocument()
    // Save-to-file remains for inlined query-result bytes (lives in the header).
    expect(screen.getByTestId('blob-save-file')).toBeEnabled()
  })

  it('renders separated acquire/export and destructive toolbar groups in edit mode', async () => {
    render(<BlobViewerDialog {...baseProps} initialBase64={TEXT_B64} />)
    await screen.findByTestId('blob-action-bar')

    // Acquire/export group.
    expect(screen.getByTestId('blob-load-file')).toHaveTextContent('Load file')
    expect(screen.getByTestId('blob-paste-toggle')).toHaveTextContent('Paste')
    expect(screen.getByTestId('blob-save-file')).toHaveTextContent('Save to file')
    // Destructive group: text-labelled, with tooltips.
    const setNull = screen.getByTestId('blob-set-null')
    const clear = screen.getByTestId('blob-clear')
    expect(setNull).toHaveTextContent('Set NULL')
    expect(setNull).toHaveAttribute('title')
    expect(clear).toHaveTextContent('Clear')
    expect(clear).toHaveAttribute('title')
  })

  it('surfaces a toast when paste input is malformed', async () => {
    const user = userEvent.setup()
    const onApply = vi.fn()
    render(<BlobViewerDialog {...baseProps} onApply={onApply} initialBase64="" />)

    await user.click(screen.getByTestId('blob-paste-toggle'))
    await user.type(screen.getByTestId('blob-paste-input'), '!!! not valid @@@')
    await user.click(screen.getByTestId('blob-paste-apply'))

    await expectToast('error', 'parse')
    expect(onApply).not.toHaveBeenCalled()
  })

  // -- Loader rejection / decode failure ------------------------------------

  it('falls back to empty state and toasts when the loader rejects', async () => {
    const loader = vi.fn(async (): Promise<BlobValueResponse> => {
      throw new Error('boom')
    })
    render(<BlobViewerDialog {...baseProps} loader={loader} />)

    expect(await screen.findByTestId('blob-empty-state')).toBeInTheDocument()
    await expectToast('error', 'load')
  })

  it('falls back to empty state and toasts when initialBase64 cannot be decoded', async () => {
    render(<BlobViewerDialog {...baseProps} mode="view" initialBase64="@@@invalid@@@" />)

    await expectToast('error', 'decode')
    expect(await screen.findByTestId('blob-empty-state')).toBeInTheDocument()
  })
})
