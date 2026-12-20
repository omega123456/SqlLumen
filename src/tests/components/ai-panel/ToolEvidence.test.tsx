import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HookNotice, ToolEvidence } from '../../../components/ai-panel/ToolEvidence'
import { describeEvidence } from '../../../components/ai-panel/tool-evidence-model'
import {
  COMPLETED_REMOTE_EVIDENCE,
  DENIED_READ_EVIDENCE,
  DENIED_REMOTE_EVIDENCE,
  HANDBOOK_EVIDENCE,
  HANDBOOK_TOOL_DESCRIPTION,
  LINE_READ_EVIDENCE,
  MALFORMED_REMOTE_EVIDENCE,
} from './assistant.fixtures'

describe('ToolEvidence and HookNotice', () => {
  it('shows only the tool description even when the stored result is truncated', () => {
    render(<ToolEvidence item={HANDBOOK_EVIDENCE} />)

    expect(screen.getByTestId('ai-tool-evidence').textContent).toBe(HANDBOOK_TOOL_DESCRIPTION)
  })

  it('renders line reads, denied tool reasons and hook notices cleanly', () => {
    render(
      <>
        <ToolEvidence item={LINE_READ_EVIDENCE} />
        <ToolEvidence item={DENIED_READ_EVIDENCE} />
        <HookNotice text="Repeat skipped" />
      </>
    )

    expect(screen.getAllByTestId('ai-tool-evidence').map((el) => el.textContent)).toEqual([
      'Read lines 418–426 +1 more',
      'Read data · not allowed: Writes are never allowed',
    ])
    expect(screen.getByTestId('ai-hook-notice')).toHaveTextContent('Repeat skipped')
    expect(describeEvidence({ ...LINE_READ_EVIDENCE, input: {} })).toBe('Read lines')
    expect(describeEvidence({ ...LINE_READ_EVIDENCE, tool: 'result_query' })).toBe(
      'Queried a stored result'
    )
    expect(describeEvidence(COMPLETED_REMOTE_EVIDENCE)).toBe('Used codemap_route on forge-mcp')
    expect(describeEvidence(DENIED_REMOTE_EVIDENCE)).toBe(
      'Used codemap_route on forge-mcp · not allowed: The arguments do not match the current MCP schema.'
    )
    expect(describeEvidence(MALFORMED_REMOTE_EVIDENCE)).toBe(
      'Used call_remote_tool · not allowed: The arguments do not match the current MCP schema.'
    )
  })

  it('describes memory read and write tool calls', () => {
    const SECOND_MEMORY_ID = 2
    const EDITED_MEMORY_ID = 7
    const DELETED_MEMORY_ID = 9
    const memoryBase = {
      callId: 'm1',
      label: null,
      target: null,
      state: 'completed' as const,
      message: null,
      result: null,
    }
    expect(
      describeEvidence({
        ...memoryBase,
        tool: 'read_memory',
        input: { ids: [1, SECOND_MEMORY_ID] },
      })
    ).toBe('Read saved memories')
    expect(
      describeEvidence({
        ...memoryBase,
        tool: 'save_memory',
        input: { type: 'domain', summary: 'Valid bookings', content: 'Exclude cancelled' },
      })
    ).toBe('Saved memory “Valid bookings”')
    expect(describeEvidence({ ...memoryBase, tool: 'save_memory', input: {} })).toBe(
      'Saved a connection memory'
    )
    expect(
      describeEvidence({ ...memoryBase, tool: 'edit_memory', input: { id: EDITED_MEMORY_ID } })
    ).toBe('Updated memory #7')
    expect(describeEvidence({ ...memoryBase, tool: 'edit_memory', input: {} })).toBe(
      'Updated a connection memory'
    )
    expect(
      describeEvidence({ ...memoryBase, tool: 'delete_memory', input: { id: DELETED_MEMORY_ID } })
    ).toBe('Deleted memory #9')
    expect(describeEvidence({ ...memoryBase, tool: 'delete_memory', input: {} })).toBe(
      'Deleted a connection memory'
    )
  })

  it('toggles a Show/Hide details card for completed save_memory and edit_memory calls', async () => {
    const user = userEvent.setup()
    const savedItem = {
      callId: 'save-1',
      tool: 'save_memory',
      label: null,
      target: null,
      input: {
        type: 'domain',
        summary: 'Bookings live in itinerary',
        content: 'Use sykes_reservations.itinerary instead of bookings.',
      },
      state: 'completed' as const,
      message: null,
      result: null,
    }
    const deniedItem = { ...savedItem, callId: 'save-2', state: 'denied' as const }
    const DELETED_ID = 3
    const deleteItem = {
      ...savedItem,
      callId: 'del-1',
      tool: 'delete_memory',
      input: { id: DELETED_ID },
    }

    render(
      <>
        <ToolEvidence item={savedItem} />
        <ToolEvidence item={deniedItem} />
        <ToolEvidence item={deleteItem} />
      </>
    )

    const toggle = screen.getByTestId('ai-memory-write-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('Show')
    expect(screen.queryByTestId('ai-memory-write-details')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveTextContent('Hide')
    const details = screen.getByTestId('ai-memory-write-details')
    expect(details).toHaveTextContent('Domain')
    expect(details).toHaveTextContent('Use sykes_reservations.itinerary instead of bookings.')

    await user.click(toggle)
    expect(screen.queryByTestId('ai-memory-write-details')).not.toBeInTheDocument()
  })
})
