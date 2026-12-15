import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryReview } from '../../../components/ai-panel/QueryReview'
import { ipc } from '../../ipc-mock'
import {
  PENDING_APPROVAL,
  QUEUED_OPERATION,
  REMOTE_RUNNING_OPERATION,
  RUNNING_OPERATION,
  STOP_FAILED_OPERATION,
  STOPPING_OPERATION,
} from './assistant.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('QueryReview', () => {
  it('renders SQL, ordered bound values, limits, Copy SQL, Approve once and Reject', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeText },
    })

    render(<QueryReview approval={PENDING_APPROVAL} operation={null} />)

    expect(screen.getByTestId('ai-query-review')).toHaveTextContent('Awaiting approval')
    expect(screen.getByTestId('ai-review-sql')).toHaveTextContent('SELECT')
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    expect(screen.getByText('100 rows · 64 KiB · 60 s')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Copy SQL' }))
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(PENDING_APPROVAL.request.statement)
    })

    await user.click(screen.getByTestId('ai-approve-once'))
    await user.click(screen.getByTestId('ai-reject'))

    expect(ipc.payloads('assistant_decide_approval')).toEqual([
      {
        approvalId: PENDING_APPROVAL.approvalId,
        session: PENDING_APPROVAL.request.identity.session,
        chat: PENDING_APPROVAL.request.identity.chat,
        fingerprint: PENDING_APPROVAL.fingerprint,
        decision: 'approve',
      },
      {
        approvalId: PENDING_APPROVAL.approvalId,
        session: PENDING_APPROVAL.request.identity.session,
        chat: PENDING_APPROVAL.request.identity.chat,
        fingerprint: PENDING_APPROVAL.fingerprint,
        decision: 'reject',
      },
    ])
  })

  it('distinguishes queued, running, stopping, failed-stop retry and terminal outcomes while showing bound values', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<QueryReview approval={null} operation={QUEUED_OPERATION} />)
    expect(screen.getByRole('status')).toHaveTextContent('Queued · position 2')
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    expect(screen.getByTestId('ai-stop-operation')).toHaveTextContent('Cancel')

    rerender(<QueryReview approval={null} operation={RUNNING_OPERATION} stateSince={Date.now()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Running')
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    await user.click(screen.getByTestId('ai-stop-operation'))
    expect(ipc.calls('assistant_stop_operation')).toEqual([
      { operationId: RUNNING_OPERATION.operationId },
    ])

    rerender(<QueryReview approval={null} operation={STOPPING_OPERATION} />)
    expect(screen.getByTestId('ai-stop-operation')).toBeDisabled()
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )

    rerender(<QueryReview approval={null} operation={STOP_FAILED_OPERATION} />)
    expect(screen.getByRole('status')).toHaveTextContent('Stop failed · Control checkout timed out')
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    expect(screen.getByTestId('ai-stop-operation')).toHaveTextContent('Try stop again')
    await user.click(screen.getByTestId('ai-stop-operation'))
    expect(ipc.calls('assistant_stop_operation')).toEqual([
      { operationId: RUNNING_OPERATION.operationId },
      { operationId: STOP_FAILED_OPERATION.operationId },
    ])

    rerender(
      <QueryReview
        approval={null}
        operation={RUNNING_OPERATION}
        finished={{ operation: RUNNING_OPERATION, terminal: { terminal: 'timedOut' } }}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Timed out after 60 s')
    expect(screen.queryByTestId('ai-stop-operation')).not.toBeInTheDocument()
  })

  it('shows a remote tool call as a status card without SQL or a read deadline', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <QueryReview approval={null} operation={REMOTE_RUNNING_OPERATION} stateSince={Date.now()} />
    )
    const card = screen.getByTestId('ai-remote-call-review')
    expect(within(card).getByRole('status')).toHaveTextContent('Running')
    expect(screen.queryByTestId('ai-review-sql')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy SQL' })).not.toBeInTheDocument()
    expect(screen.queryByText(/remaining/)).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ai-stop-operation'))
    expect(ipc.calls('assistant_stop_operation')).toEqual([
      { operationId: REMOTE_RUNNING_OPERATION.operationId },
    ])

    rerender(
      <QueryReview
        approval={null}
        operation={REMOTE_RUNNING_OPERATION}
        finished={{ operation: REMOTE_RUNNING_OPERATION, terminal: { terminal: 'timedOut' } }}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(/^Timed out$/)
  })
})
