import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryReview } from '../../../components/ai-panel/QueryReview'
import { Button } from '../../../components/common/Button'
import { ipc } from '../../ipc-mock'
import { makeOperationMetrics } from '../../helpers/ai-test-utils'
import {
  EXTENSION_APPROVAL,
  EXTENSION_REASON,
  LONG_READ_LIMIT_SECONDS,
  PENDING_APPROVAL,
  QUEUED_OPERATION,
  RUNNING_OPERATION,
  STOP_FAILED_OPERATION,
  STOPPING_OPERATION,
} from './assistant.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
})

function legacySnapshots() {
  const operation = { ...RUNNING_OPERATION, details: { ...RUNNING_OPERATION.details } }
  Reflect.deleteProperty(operation.details, 'timeLimitSeconds')
  const approval = { ...PENDING_APPROVAL, request: { ...PENDING_APPROVAL.request } }
  Reflect.deleteProperty(approval.request, 'extension')
  return { operation, approval }
}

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
    expect(screen.getByText(PENDING_APPROVAL.request.limits)).toBeInTheDocument()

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

  it('explains the longer request before the SQL without moving focus or approving on Enter', async () => {
    const user = userEvent.setup()
    const outside = <Button>Outside the review</Button>
    const { rerender } = render(<div>{outside}</div>)
    const outsideButton = await screen.findByRole('button', { name: 'Outside the review' })
    await user.click(outsideButton)

    rerender(
      <div>
        {outside}
        <QueryReview approval={EXTENSION_APPROVAL} operation={null} />
      </div>
    )

    expect(outsideButton).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('Needs more time · up to 5 min')
    const message = screen.getByText(
      'The last run timed out after 1 min. The assistant wants to run the same query once more, for up to 5 min.'
    )
    const reason = screen.getByText(`Reason: ${EXTENSION_REASON}`)
    expect(message).toAppearBefore(reason)
    expect(reason).toAppearBefore(screen.getByTestId('ai-review-sql'))
    expect(screen.getByText(EXTENSION_APPROVAL.request.limits)).toBeVisible()
    expect(screen.queryByText(/remaining/)).not.toBeInTheDocument()
    const allow = screen.getByRole('button', { name: 'Allow 5 min once' })
    expect(allow).toHaveAttribute('data-variant', 'accent')
    expect(screen.getByRole('button', { name: 'Reject' })).toBeVisible()

    await user.keyboard('{Enter}')
    expect(ipc.payloads('assistant_decide_approval')).toEqual([])
    await user.click(allow)
    expect(ipc.payloads('assistant_decide_approval')[0]).toMatchObject({ decision: 'approve' })
  })

  it('distinguishes queued, running, stopping, failed-stop retry and terminal outcomes while showing bound values', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<QueryReview approval={null} operation={QUEUED_OPERATION} />)
    expect(screen.getByRole('status')).toHaveTextContent('Queued · position 2')
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '1. string failed'
    )
    expect(screen.getByTestId('ai-stop-operation')).toHaveTextContent('Cancel')

    const longRunning = {
      ...RUNNING_OPERATION,
      details: { ...RUNNING_OPERATION.details, timeLimitSeconds: LONG_READ_LIMIT_SECONDS },
    }
    rerender(<QueryReview approval={null} operation={longRunning} stateSince={Date.now()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Running')
    expect(screen.getByText('300 s remaining')).toBeVisible()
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

    const timedOut = {
      operation: longRunning,
      terminal: { terminal: 'timedOut' } as const,
      metrics: makeOperationMetrics({ rows: null }),
    }
    rerender(<QueryReview approval={null} operation={null} finished={timedOut} />)
    expect(screen.getByRole('status')).toHaveTextContent('Timed out after 5 min')
    expect(screen.queryByTestId('ai-stop-operation')).not.toBeInTheDocument()

    const { operation: legacyOperation, approval: legacyApproval } = legacySnapshots()
    rerender(<QueryReview approval={legacyApproval} operation={null} />)
    expect(screen.getByRole('button', { name: 'Approve once' })).toBeVisible()
    rerender(<QueryReview approval={null} operation={legacyOperation} stateSince={Date.now()} />)
    expect(screen.queryByText(/remaining/)).not.toBeInTheDocument()
    rerender(
      <QueryReview
        approval={null}
        operation={null}
        finished={{ ...timedOut, operation: legacyOperation }}
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(/^Timed out$/)
  })
})
