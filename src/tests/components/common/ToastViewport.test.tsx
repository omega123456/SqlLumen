import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ToastViewport } from '../../../components/common/ToastViewport'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'

const DEFAULT_TOAST_DURATION_MS = 5000
const TOAST_HEADING_LEVEL = 3

describe('ToastViewport', () => {
  beforeEach(() => {
    _resetToastTimeoutsForTests()
    useToastStore.setState({ toasts: [] })
  })

  it('renders nothing when there are no toasts', () => {
    const { container } = render(<ToastViewport />)
    expect(container.firstChild).toBeNull()
  })

  it('renders success, error, and warning variants with correct roles', () => {
    useToastStore.setState({
      toasts: [
        {
          id: 'a',
          variant: 'success',
          title: 'Done',
          message: 'ok',
          durationMs: DEFAULT_TOAST_DURATION_MS,
        },
        {
          id: 'b',
          variant: 'error',
          title: 'Failed',
          message: 'bad',
          durationMs: DEFAULT_TOAST_DURATION_MS,
        },
        {
          id: 'c',
          variant: 'warning',
          title: 'FYI',
          durationMs: DEFAULT_TOAST_DURATION_MS,
        },
      ],
    })

    render(<ToastViewport />)

    const items = screen.getAllByTestId('toast-item')
    expect(
      items.map((item) => ({
        variant: item.getAttribute('data-toast-variant'),
        role: item.getAttribute('role'),
      }))
    ).toEqual([
      { variant: 'success', role: 'status' },
      { variant: 'error', role: 'alert' },
      { variant: 'warning', role: 'status' },
    ])

    const successToast = items[0]
    const errorToast = items[1]
    const warningToast = items[2]

    expect(
      within(successToast).getByRole('heading', { level: TOAST_HEADING_LEVEL })
    ).toHaveTextContent('Done')
    expect(within(successToast).getByText('ok')).toBeInTheDocument()
    expect(within(errorToast).getByText('bad')).toBeInTheDocument()
    expect(
      within(warningToast).getByRole('heading', { level: TOAST_HEADING_LEVEL })
    ).toHaveTextContent('FYI')
  })

  it('dismiss button removes that toast', async () => {
    const user = userEvent.setup()
    useToastStore.setState({
      toasts: [
        {
          id: 'x',
          variant: 'warning',
          title: 'Close me',
          durationMs: DEFAULT_TOAST_DURATION_MS,
        },
      ],
    })

    render(<ToastViewport />)

    await user.click(screen.getByTestId('toast-dismiss'))

    expect(useToastStore.getState().toasts).toEqual([])
    expect(screen.queryByTestId('toast-stack')).not.toBeInTheDocument()
  })
})
