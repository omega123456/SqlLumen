import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryWorkspaceAiRail } from '../../../components/ai-panel/QueryWorkspaceAiRail'

describe('QueryWorkspaceAiRail', () => {
  it('renders the icon rail with expanded state and triggers onToggle', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()

    const { rerender } = render(<QueryWorkspaceAiRail isOpen={false} onToggle={onToggle} />)

    expect(screen.getByTestId('ai-workspace-sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('ai-workspace-rail')).toBeInTheDocument()
    const button = screen.getByTestId('ai-sidebar-expand')
    expect(button).toHaveAttribute('aria-label', 'Open AI assistant')
    expect(button).toHaveAttribute('aria-expanded', 'false')

    await user.click(button)
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(expect.anything())

    rerender(<QueryWorkspaceAiRail isOpen={true} onToggle={onToggle} />)
    expect(screen.getByTestId('ai-sidebar-expand')).toHaveAttribute(
      'aria-label',
      'Hide AI assistant'
    )
    expect(screen.getByTestId('ai-sidebar-expand')).toHaveAttribute('aria-expanded', 'true')
  })
})
