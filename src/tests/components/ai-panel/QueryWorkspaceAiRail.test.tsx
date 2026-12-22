import { beforeEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryWorkspaceAiRail } from '../../../components/ai-panel/QueryWorkspaceAiRail'
import { resetAssistantStore, useAssistantStore } from '../../../stores/ai-store/sessions'
import { makeApprovalSnapshot } from '../../helpers/ai-test-utils'

const APPROVAL = makeApprovalSnapshot()
const CONNECTION_ID = APPROVAL.request.identity.connectionId

beforeEach(resetAssistantStore)

describe('QueryWorkspaceAiRail', () => {
  it('renders the icon rail with expanded state and triggers onToggle', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()

    const { rerender } = render(
      <QueryWorkspaceAiRail connectionId={CONNECTION_ID} isOpen={false} onToggle={onToggle} />
    )

    expect(screen.getByTestId('ai-workspace-sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    const button = screen.getByTestId('ai-sidebar-expand')
    expect(button).toHaveAttribute('aria-label', 'Open AI assistant')
    expect(button).toHaveAttribute('aria-expanded', 'false')

    await user.click(button)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(expect.anything())

    rerender(
      <QueryWorkspaceAiRail connectionId={CONNECTION_ID} isOpen={true} onToggle={onToggle} />
    )
    expect(screen.getByTestId('ai-sidebar-expand')).toHaveAttribute(
      'aria-label',
      'Hide AI assistant'
    )
    expect(screen.getByTestId('ai-sidebar-expand')).toHaveAttribute('aria-expanded', 'true')
  })

  it('marks the closed rail only when this connection waits for an approval', () => {
    act(() => useAssistantStore.setState({ approvals: { [APPROVAL.approvalId]: APPROVAL } }))
    const onToggle = vi.fn()
    const { rerender } = render(
      <QueryWorkspaceAiRail connectionId={CONNECTION_ID} isOpen={false} onToggle={onToggle} />
    )
    expect(
      screen.getByRole('button', { name: 'Open AI assistant, approval needed' })
    ).toContainElement(screen.getByTestId('ai-approval-dot'))

    rerender(<QueryWorkspaceAiRail connectionId="other" isOpen={false} onToggle={onToggle} />)
    expect(screen.queryByTestId('ai-approval-dot')).not.toBeInTheDocument()
  })
})
