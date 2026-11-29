import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmDialog } from '../../../components/dialogs/ConfirmDialog'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('ConfirmDialog', () => {
  const defaultProps = {
    isOpen: true,
    title: 'Drop table',
    message: (
      <>
        Are you sure you want to drop table <strong>users</strong>?
      </>
    ),
    confirmLabel: 'Drop table',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
  }

  it('renders title and message', () => {
    render(<ConfirmDialog {...defaultProps} />)
    // Title appears in the h2 heading
    expect(screen.getByRole('heading', { name: /Drop table/ })).toBeInTheDocument()
    expect(screen.getByText(/Are you sure you want to drop table/)).toBeInTheDocument()
    expect(screen.getByText('users')).toBeInTheDocument()
  })

  it('renders confirm button with custom label', () => {
    render(<ConfirmDialog {...defaultProps} confirmLabel="Delete Everything" />)
    expect(screen.getByTestId('confirm-confirm-button')).toHaveTextContent('Delete Everything')
  })

  it('cancel button calls onCancel', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<ConfirmDialog {...defaultProps} onCancel={onCancel} />)

    await user.click(screen.getByTestId('confirm-cancel-button'))
    expect(onCancel).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('confirm button calls onConfirm', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<ConfirmDialog {...defaultProps} onConfirm={onConfirm} />)

    await user.click(screen.getByTestId('confirm-confirm-button'))
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('focuses the confirm button when opened, or Cancel when asked to', async () => {
    const { unmount } = render(<ConfirmDialog {...defaultProps} />)
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(screen.getByTestId('confirm-confirm-button')).toHaveFocus()
    unmount()

    render(<ConfirmDialog {...defaultProps} initialFocus="cancel" />)
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(screen.getByTestId('confirm-cancel-button')).toHaveFocus()
  })

  it('isLoading disables confirm button and shows a spinner with loading state', () => {
    render(<ConfirmDialog {...defaultProps} isLoading />)
    const btn = screen.getByTestId('confirm-confirm-button')
    expect(btn).toBeDisabled()
    expect(btn).toHaveTextContent('Processing...')
    expect(btn.querySelector('span[aria-hidden="true"]')).toBeInTheDocument()
  })

  it('renders "This action cannot be undone." warning', () => {
    render(<ConfirmDialog {...defaultProps} />)
    expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument()
  })

  it('has data-testid="confirm-dialog"', () => {
    render(<ConfirmDialog {...defaultProps} />)
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
  })

  it('backdrop click calls onCancel', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<ConfirmDialog {...defaultProps} onCancel={onCancel} />)

    const backdrop = screen.getByTestId('confirm-dialog')
    await user.click(backdrop)
    expect(onCancel).toHaveBeenCalledExactlyOnceWith()
  })

  it('shows error message when error prop is provided', () => {
    render(<ConfirmDialog {...defaultProps} error="Something went wrong" />)
    expect(screen.getByTestId('confirm-dialog-error')).toHaveTextContent('Something went wrong')
  })

  it('does not show error when error is null', () => {
    render(<ConfirmDialog {...defaultProps} error={null} />)
    expect(screen.queryByTestId('confirm-dialog-error')).not.toBeInTheDocument()
  })

  it('nonDismissible disables Cancel button', () => {
    render(<ConfirmDialog {...defaultProps} nonDismissible />)
    expect(screen.getByTestId('confirm-cancel-button')).toBeDisabled()
  })

  it('nonDismissible prevents Escape key dismissal', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<ConfirmDialog {...defaultProps} nonDismissible onCancel={onCancel} />)
    await user.keyboard('{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('nonDismissible prevents backdrop click dismissal', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<ConfirmDialog {...defaultProps} nonDismissible onCancel={onCancel} />)
    const backdrop = screen.getByTestId('confirm-dialog')
    await user.click(backdrop)
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('hideCancel renders only the confirm button, in the right-hand action slot', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog
        {...defaultProps}
        hideCancel
        confirmLabel="OK"
        warningText={null}
        onConfirm={onConfirm}
      />
    )
    expect(screen.queryByTestId('confirm-cancel-button')).not.toBeInTheDocument()
    const okButton = screen.getByTestId('confirm-confirm-button')
    expect(okButton).toHaveTextContent('OK')
    expect(Array.from(okButton.parentElement?.children ?? [])).toEqual([okButton])
    await user.click(okButton)
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'click' }))
  })

  it('hideCancel still lets Escape close the dialog', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(<ConfirmDialog {...defaultProps} hideCancel onCancel={onCancel} />)
    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalled()
  })

  it('renders Cancel by default', () => {
    render(<ConfirmDialog {...defaultProps} />)
    expect(screen.getByTestId('confirm-cancel-button')).toBeInTheDocument()
  })
})
