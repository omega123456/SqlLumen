import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiChatInput } from '../../../../components/ai-panel/AiChatInput'
import { AssistantDock } from '../../../../components/ai-panel/dock/AssistantDock'
import {
  MINIMUM_VISIBLE_MS,
  REVEAL_AFTER_MS,
} from '../../../../components/ai-panel/dock/work-visibility'
import type { OperationSnapshot } from '../../../../lib/ai-commands'
import { withoutKey } from '../../../../lib/record-utils'
import {
  resetAssistantStore,
  useAssistantStore,
  type AssistantStoreState,
} from '../../../../stores/ai-store/sessions'
import { useSettingsStore } from '../../../../stores/settings-store'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import { seedConnectionSession } from '../../../helpers/ai-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { EXTENSION_APPROVAL, EXTENSION_REASON } from '../assistant.fixtures'
import {
  DOCK_CHAT,
  DOCK_CONNECTION,
  OUTCOME_NOTICES,
  readApproval,
  readOperation,
  remoteOperation,
  STOP_FAILED,
  THREE_READS_TURN,
  type ReadName,
} from './dock.fixtures'

const START_MS = 1_800_000_000_000
const CLOCK_TICK_MS = 1000
const TWO_SECONDS_MS = 2000
const APPROVED_DELIVERIES = { approvalId: 'approval-deliveries', decision: 'approve' }
const READS: ReadName[] = ['deliveries', 'carriers', 'addresses']

function change(state: Partial<AssistantStoreState>) {
  act(() => useAssistantStore.setState(state))
}

function operationsById(operations: OperationSnapshot[]) {
  return Object.fromEntries(operations.map((operation) => [operation.operationId, operation]))
}

function showOperation(operation: OperationSnapshot | null, since = START_MS) {
  if (!operation) {
    change({ operations: {}, operationsSince: {} })
    return
  }
  const { operationId, state } = operation
  change({
    operations: { [operationId]: operation },
    operationsSince: { [operationId]: { state: state.state, since: since } },
  })
}

function waitForDecisions(names: ReadName[]) {
  const approvals = names.map(readApproval)
  change({
    liveTurns: { [DOCK_CHAT]: THREE_READS_TURN },
    approvals: Object.fromEntries(approvals.map((approval) => [approval.approvalId, approval])),
    operations: operationsById(
      names.map((name) => readOperation(name, { state: 'awaitingApproval' }))
    ),
  })
}

function settleApproval(name: ReadName, operation: OperationSnapshot | null) {
  const { approvals, operations } = useAssistantStore.getState()
  const others = withoutKey(operations, `op-${name}`)
  change({
    approvals: withoutKey(approvals, `approval-${name}`),
    operations: operation ? { ...others, [operation.operationId]: operation } : others,
  })
}

function renderDock(onContinue = vi.fn()) {
  render(
    <AssistantDock
      target={{ connectionId: DOCK_CONNECTION, chatId: DOCK_CHAT }}
      onContinue={onContinue}
    >
      <AiChatInput connectionId={DOCK_CONNECTION} chatId={DOCK_CHAT} connectionLabel="Commerce" />
    </AssistantDock>
  )
}

function decidedApprovals() {
  return ipc.payloads('assistant_decide_approval')
}

function advance(milliseconds: number) {
  act(() => vi.advanceTimersByTime(milliseconds))
}

beforeEach(() => {
  silenceConsole()
  vi.clearAllMocks()
  resetAssistantStore()
  resetSettingsStore(
    settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': 'http://localhost', 'ai.model': 'qwen3' })
  )
  seedConnectionSession(DOCK_CONNECTION)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('AssistantDock decisions', () => {
  it('asks about one read with its SQL, bound values and limits, and takes no focus when it opens', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeText },
    })
    renderDock()
    const field = screen.getByTestId('ai-chat-textarea')
    await user.click(field)
    waitForDecisions(['deliveries'])

    const region = screen.getByRole('region', { name: 'Decision needed' })
    expect(field).toHaveFocus()
    expect(region).toHaveTextContent('Run this read on shop.deliveries?')
    expect(screen.getByRole('status')).toHaveTextContent('1 read needs your decision')
    const { statement, limits } = readApproval('deliveries').request
    expect(within(region).getByTestId('ai-review-sql').textContent).toBe(statement)
    expect(within(region).getByRole('list', { name: 'Bound values in order' })).toHaveTextContent(
      '?1 failed string'
    )
    expect(region).toHaveTextContent(limits)
    await user.click(within(region).getByRole('button', { name: 'Copy SQL' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(statement))

    await user.click(within(region).getByRole('button', { name: 'Reject: shop.deliveries' }))
    expect(decidedApprovals()).toMatchObject([
      { approvalId: 'approval-deliveries', decision: 'reject' },
    ])
  })

  it('explains the longer request before the SQL without moving focus or approving on Enter', async () => {
    const user = userEvent.setup()
    renderDock()
    const field = screen.getByTestId('ai-chat-textarea')
    await user.click(field)
    const request = { ...readApproval('deliveries').request }
    const approval = {
      ...EXTENSION_APPROVAL,
      request: { ...EXTENSION_APPROVAL.request, identity: request.identity },
    }
    change({ approvals: { [approval.approvalId]: approval } })

    expect(field).toHaveFocus()
    expect(screen.getByText('Give this read up to 5 min?')).toBeVisible()
    const reason = screen.getByText(`It stopped after 1 min. ${EXTENSION_REASON}`)
    expect(reason).toAppearBefore(screen.getByTestId('ai-review-sql'))
    const allow = screen.getByRole('button', { name: 'Allow 5 min once: shop.deliveries' })
    await user.keyboard('{Enter}')
    expect(decidedApprovals()).toEqual([])
    await user.click(allow)
    expect(decidedApprovals()).toMatchObject([{ decision: 'approve' }])
  })

  it('moves focus from one decision to the next row, so a second Enter approves nothing unread', async () => {
    const user = userEvent.setup()
    renderDock()
    waitForDecisions(READS)
    expect(screen.getByRole('status')).toHaveTextContent('3 reads need your decision')
    expect(screen.getByText('0 of 3 decided')).toBeVisible()

    act(() => screen.getByRole('button', { name: 'Approve once: shop.deliveries' }).focus())
    await user.keyboard('{Enter}{Enter}')
    expect(decidedApprovals()).toMatchObject([APPROVED_DELIVERIES])
    settleApproval('deliveries', readOperation('deliveries', { state: 'running' }))
    const carriers = screen.getByRole('button', { name: 'Read 2: shop.carriers' })
    await waitFor(() => expect(carriers).toHaveFocus())
    await user.keyboard('{Enter}')
    expect(decidedApprovals()).toMatchObject([APPROVED_DELIVERIES])
    expect(screen.getByRole('button', { name: 'Stop: shop.deliveries' })).toBeVisible()

    settleApproval('carriers', readOperation('carriers', { state: 'queued', position: 1 }))
    expect(screen.getByText('approved, runs next')).toBeVisible()
    expect(screen.getByText('1 read needs you')).toBeVisible()
    act(() => screen.getByRole('button', { name: 'Reject: shop.addresses' }).focus())
    settleApproval('addresses', null)
    const [running, queued] = screen.getAllByTestId('ai-running-row')
    await waitFor(() => expect(running).toHaveFocus())
    expect(queued).toHaveTextContent('Queued · next up')
    expect(within(queued).getByTestId('ai-stop-operation')).toHaveTextContent('Cancel')
    showOperation(readOperation('carriers', { state: 'running' }))
    await waitFor(() => expect(queued).toHaveFocus())
  })

  it('shows the SQL of a running read on demand while another read waits', async () => {
    const user = userEvent.setup()
    renderDock()
    waitForDecisions(['deliveries', 'carriers'])
    settleApproval('deliveries', readOperation('deliveries', { state: 'running' }))
    const [row] = within(screen.getByRole('region')).getAllByRole('listitem')
    expect(within(row).queryByTestId('ai-review-sql')).not.toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Read 1: shop.deliveries' }))
    expect(within(row).getByTestId('ai-review-sql')).toHaveTextContent('SELECT')
    expect(screen.getByRole('button', { name: 'Approve once: shop.carriers' })).toBeVisible()
  })

  it('opens a waiting read out of order and shows why an answer was not accepted', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_decide_approval', () => {
      throw new Error('The approval request is no longer pending')
    })
    ipc.override('assistant_activity', () => ({
      lastSequence: 1,
      sessions: [],
      pendingApprovals: [readApproval('carriers'), readApproval('addresses')],
      operations: [],
    }))
    renderDock()
    waitForDecisions(['carriers', 'addresses'])
    await user.click(screen.getByRole('button', { name: 'Read 2: shop.addresses' }))
    expect(screen.queryByRole('button', { name: /carriers$/, expanded: true })).toBeNull()

    const approve = screen.getByRole('button', { name: 'Approve once: shop.addresses' })
    await user.click(approve)
    expect(await screen.findByRole('alert')).toHaveTextContent('no longer pending')
    await user.click(approve)
    const retried = { approvalId: 'approval-addresses', decision: 'approve' }
    expect(decidedApprovals()).toMatchObject([retried, retried])
  })
})

describe('AssistantDock running work', () => {
  it('waits 1 s before it shows a read, fills its edge, and stops it', () => {
    vi.useFakeTimers()
    vi.setSystemTime(START_MS)
    renderDock()
    showOperation(readOperation('deliveries', { state: 'running' }))
    advance(REVEAL_AFTER_MS - 1)
    expect(screen.queryByTestId('ai-running-row')).not.toBeInTheDocument()

    advance(1)
    expect(screen.getByRole('region', { name: 'Assistant activity' })).toHaveTextContent(
      'Reading shop.deliveries0:01 of 1:00Stop read'
    )
    advance(TWO_SECONDS_MS)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '5')
    const read = screen.getByRole('button', { name: 'Reading shop.deliveries', expanded: false })
    expect(screen.queryByTestId('ai-review-sql')).not.toBeInTheDocument()
    act(() => read.click())
    expect(screen.getByTestId('ai-review-sql').textContent).toBe(
      readApproval('deliveries').request.statement
    )
    expect(screen.getByRole('list', { name: 'Bound values in order' })).toHaveTextContent('failed')
    act(() => read.click())
    expect(screen.queryByTestId('ai-review-sql')).not.toBeInTheDocument()
    act(() => screen.getByRole('button', { name: 'Stop read: shop.deliveries' }).click())
    expect(ipc.calls('assistant_stop_operation')).toEqual([{ operationId: 'op-deliveries' }])
  })

  it('keeps work visible for 300 ms after a quick finish and never shows work that ended sooner', () => {
    vi.useFakeTimers()
    vi.setSystemTime(START_MS)
    renderDock()
    showOperation(remoteOperation({ state: 'running' }))
    advance(REVEAL_AFTER_MS)
    expect(screen.getByTestId('ai-running-row')).toHaveTextContent(
      'Using codemap_trace on forge-mcp'
    )
    expect(screen.queryByTestId('ai-dock-sql-toggle')).not.toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    showOperation(null)
    advance(MINIMUM_VISIBLE_MS - 1)
    expect(screen.getByTestId('ai-running-row')).toBeInTheDocument()
    advance(1)
    expect(screen.queryByTestId('ai-running-row')).not.toBeInTheDocument()

    showOperation(remoteOperation({ state: 'running' }), Date.now())
    advance(MINIMUM_VISIBLE_MS)
    showOperation(null)
    advance(CLOCK_TICK_MS)
    expect(screen.queryByTestId('ai-running-row')).not.toBeInTheDocument()
  })

  it('keeps focus while a call stops, reports a failed stop, and hands focus to the message field', async () => {
    const startedEarlier = () => Date.now() - TWO_SECONDS_MS
    renderDock()
    showOperation(remoteOperation({ state: 'running' }), startedEarlier())
    const stop = await screen.findByRole('button', {
      name: 'Stop tool: codemap_trace on forge-mcp',
    })
    act(() => stop.focus())
    showOperation(remoteOperation({ state: 'stopping' }), startedEarlier())
    const row = screen.getByTestId('ai-running-row')
    expect(row).toHaveTextContent('Stopping…')
    await waitFor(() => expect(row).toHaveFocus())

    showOperation(remoteOperation(STOP_FAILED), startedEarlier())
    expect(row).toHaveTextContent(`Stop failed · ${STOP_FAILED.message}`)
    expect(screen.getByRole('status')).toHaveTextContent(`Stop failed: ${STOP_FAILED.message}`)
    act(() => screen.getByRole('button', { name: /^Try stop again/ }).focus())
    showOperation(null)
    await waitFor(() => expect(screen.getByTestId('ai-chat-textarea')).toHaveFocus())
    expect(screen.getByTestId('ai-dock')).toHaveAttribute('data-state', 'idle')
  })
})

describe('AssistantDock outcomes', () => {
  it.each(OUTCOME_NOTICES)(
    'offers $actions after "$outcome.outcome"',
    ({ outcome, text, actions, announcement }) => {
      renderDock()
      change({ outcomes: { [DOCK_CHAT]: outcome } })
      const notice = screen.getByTestId('ai-turn-outcome')
      const buttons = within(notice).getAllByRole('button')
      expect(notice).toHaveTextContent(text)
      expect(buttons.map((button) => button.textContent)).toEqual(actions)
      expect(screen.getByRole('status').textContent).toBe(announcement)
    }
  )

  it('continues, opens settings and dismisses a connection error', async () => {
    const user = userEvent.setup()
    const onContinue = vi.fn()
    renderDock(onContinue)
    const limit = OUTCOME_NOTICES.find(({ outcome }) => outcome.outcome === 'roundLimit')
    change({
      outcomes: limit ? { [DOCK_CHAT]: limit.outcome } : {},
      connectionErrors: { [DOCK_CONNECTION]: 'Network dropped' },
    })
    expect(screen.getByTestId('ai-error-banner')).toHaveTextContent('Network dropped')
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('ai-error-banner')).not.toBeInTheDocument()

    await waitFor(() => expect(screen.getByTestId('ai-turn-outcome')).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onContinue).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'AI settings' }))
    expect(useSettingsStore.getState().dialogSection).toBe('ai')
  })
})
