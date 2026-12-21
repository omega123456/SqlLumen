import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HookNotice, ToolEvidence } from '../../../components/ai-panel/ToolEvidence'
import {
  MINIMUM_PROGRESS_MS,
  PROGRESS_AFTER_MS,
  STOP_AFTER_MS,
} from '../../../components/ai-panel/live-call-model'
import {
  describeEvidence,
  type EvidenceItem,
} from '../../../components/ai-panel/tool-evidence-model'
import type { OperationSnapshot } from '../../../lib/ai-commands'
import { ipc } from '../../ipc-mock'
import {
  COMPLETED_REMOTE_EVIDENCE,
  DENIED_READ_EVIDENCE,
  DENIED_REMOTE_EVIDENCE,
  HANDBOOK_EVIDENCE,
  HANDBOOK_TOOL_DESCRIPTION,
  LINE_READ_EVIDENCE,
  LIVE_CALL_TEXT,
  MALFORMED_REMOTE_EVIDENCE,
  REMOTE_RUNNING_OPERATION,
  REMOTE_STOP_FAILED_MESSAGE,
  RUNNING_REMOTE_EVIDENCE,
} from './assistant.fixtures'

const START_MS = 1_800_000_000_000
const LONG_RUNNING_MS = 3000
const QUICK_FINISH_MS = 1100
const CLOCK_TICK_MS = 1000
const SECOND_IN_LINE = 2

function liveItem(state: OperationSnapshot['state'], since: number): EvidenceItem {
  const operation: OperationSnapshot = { ...REMOTE_RUNNING_OPERATION, state: state }
  return { ...RUNNING_REMOTE_EVIDENCE, live: { operation: operation, since: since } }
}

function advance(milliseconds: number) {
  const wholeSeconds = Math.floor(milliseconds / CLOCK_TICK_MS)
  for (let second = 0; second < wholeSeconds; second++) {
    act(() => vi.advanceTimersByTime(CLOCK_TICK_MS))
  }
  act(() => vi.advanceTimersByTime(milliseconds % CLOCK_TICK_MS))
}

function startClock() {
  vi.useFakeTimers()
  vi.setSystemTime(START_MS)
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
}

afterEach(() => {
  vi.useRealTimers()
})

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

  it('reveals progress after 1 s and Stop after 2 s on a running remote call, then stops it', async () => {
    const user = startClock()
    render(<ToolEvidence item={liveItem({ state: 'running' }, START_MS)} />)
    const description = screen.getByText(LIVE_CALL_TEXT.description)
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    advance(PROGRESS_AFTER_MS)
    expect(description).toContainElement(screen.getByRole('timer'))
    expect(screen.getByRole('timer').textContent).toBe(LIVE_CALL_TEXT.oneSecond)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()

    advance(STOP_AFTER_MS - PROGRESS_AFTER_MS)
    await user.click(screen.getByRole('button', { name: LIVE_CALL_TEXT.stop }))
    expect(ipc.calls('assistant_stop_operation')).toEqual([
      { operationId: REMOTE_RUNNING_OPERATION.operationId },
    ])
  })

  it('shows queue, stopping and stop-failed states, announces them and keeps focus on the control', () => {
    startClock()
    const { rerender } = render(
      <ToolEvidence item={liveItem({ state: 'queued', position: 1 }, START_MS)} />
    )
    expect(screen.getByText(LIVE_CALL_TEXT.nextUp)).toBeInTheDocument()
    rerender(
      <ToolEvidence item={liveItem({ state: 'queued', position: SECOND_IN_LINE }, START_MS)} />
    )
    expect(screen.getByText(LIVE_CALL_TEXT.secondInLine)).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    advance(STOP_AFTER_MS)
    expect(screen.getByRole('button', { name: LIVE_CALL_TEXT.cancel })).toBeVisible()

    rerender(<ToolEvidence item={liveItem({ state: 'awaitingApproval' }, START_MS)} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    const runningSince = START_MS - LONG_RUNNING_MS
    rerender(<ToolEvidence item={liveItem({ state: 'running' }, runningSince)} />)
    act(() => screen.getByRole('button', { name: LIVE_CALL_TEXT.stop }).focus())
    rerender(<ToolEvidence item={liveItem({ state: 'stopping' }, Date.now())} />)
    expect(screen.getByText(LIVE_CALL_TEXT.stopping)).toHaveFocus()
    expect(screen.getByRole('timer').textContent).toBe(' · 5 s')
    expect(screen.getByRole('status').textContent).toBe(LIVE_CALL_TEXT.stoppingAnnouncement)

    const stopFailed = { state: 'stopFailed', message: REMOTE_STOP_FAILED_MESSAGE } as const
    rerender(<ToolEvidence item={liveItem(stopFailed, Date.now())} />)
    expect(screen.getByRole('button', { name: LIVE_CALL_TEXT.retry })).toHaveFocus()
    expect(screen.getByText(LIVE_CALL_TEXT.stopFailedLine)).toBeVisible()
    expect(screen.getByRole('status').textContent).toBe(LIVE_CALL_TEXT.stopFailedAnnouncement)

    rerender(<ToolEvidence item={{ ...RUNNING_REMOTE_EVIDENCE, state: 'cancelled' }} />)
    advance(0)
    const row = screen.getByTestId('ai-tool-evidence')
    expect(row.textContent).toBe(LIVE_CALL_TEXT.stoppedRow)
    expect(row).toHaveFocus()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('keeps progress visible for 300 ms after a quick finish, then announces the failure', () => {
    startClock()
    const { rerender } = render(
      <ToolEvidence item={liveItem({ state: 'running' }, START_MS - QUICK_FINISH_MS)} />
    )
    expect(screen.getByRole('timer')).toBeInTheDocument()

    const failed = {
      ...RUNNING_REMOTE_EVIDENCE,
      state: 'failed',
      message: 'Upstream error',
    } as const
    rerender(<ToolEvidence item={failed} />)
    const progressShownMs = QUICK_FINISH_MS - PROGRESS_AFTER_MS
    advance(MINIMUM_PROGRESS_MS - progressShownMs - 1)
    expect(screen.getByRole('timer')).toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()

    advance(1)
    expect(screen.queryByRole('timer')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-tool-evidence').textContent).toBe(LIVE_CALL_TEXT.failedRow)
    expect(screen.getByRole('status').textContent).toBe(LIVE_CALL_TEXT.failedRow)
  })
})
