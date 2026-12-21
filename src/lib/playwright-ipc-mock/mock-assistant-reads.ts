import type {
  ApprovalDecisionInput,
  ApprovalSnapshot,
  ChatKey,
  OperationSnapshot,
} from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'
import { readMockWindowFlag } from './mock-session-state'
import {
  STOP_FAILED_MESSAGE,
  assistantState,
  chatOf,
  emitAssistant,
  finishOperationStep,
  finishTurn,
  identityFor,
  later,
  nextId,
  streamAnswer,
  type MockTurn,
  type PendingRead,
} from './mock-assistant-state'
import { stopRemoteCall } from './mock-assistant-remote'

const NO_LONGER_PENDING_MESSAGE = 'The approval request is no longer pending'

export function requestRead(mockTurn: MockTurn): void {
  const fixture = getStaticFixture('aiChat')
  const step = fixture.readStep
  const identity = identityFor(mockTurn, step.callId)
  emitAssistant(mockTurn, {
    kind: 'toolCallStarted',
    callId: step.callId,
    round: mockTurn.rounds.length + 1,
    tool: step.tool,
    label: null,
    target: step.target,
    input: step.input,
  })
  const operation: OperationSnapshot = {
    operationId: nextId('operation'),
    identity: identity,
    details: {
      kind: 'query',
      label: step.tool,
      target: step.target,
      statement: fixture.approval.statement,
      boundValues: fixture.approval.boundValues,
    },
    state: { state: 'awaitingApproval' },
  }
  const approval: ApprovalSnapshot = {
    approvalId: nextId('approval'),
    fingerprint: nextId('fingerprint'),
    request: { ...fixture.approval, identity: identity },
  }
  assistantState.reads.set(approval.approvalId, { approval, operation, mockTurn })
  emitAssistant(mockTurn, { kind: 'operationUpdated', operation: operation })
  emitAssistant(mockTurn, { kind: 'approvalRequested', approval: approval })
}

function settleRead(read: PendingRead, decision: 'approve' | 'reject'): void {
  const { mockTurn, operation } = read
  const fixture = getStaticFixture('aiChat')
  if (decision === 'reject') {
    finishOperationStep(mockTurn, operation, {
      stepName: 'readStep',
      status: 'rejected',
      terminal: { terminal: 'rejected' },
      metrics: fixture.rejectedMetrics,
    })
    later(() => streamAnswer(mockTurn, fixture.rejectedAnswer))
    return
  }
  const running: OperationSnapshot = { ...operation, state: { state: 'running' } }
  read.operation = running
  emitAssistant(mockTurn, { kind: 'operationUpdated', operation: running })
  if (readMockWindowFlag('__mockAiHoldRead__')) return
  completeRead(read)
}

function completeRead(read: PendingRead): void {
  const { mockTurn, operation } = read
  const fixture = getStaticFixture('aiChat')
  assistantState.reads.delete(read.approval.approvalId)
  finishOperationStep(mockTurn, operation, {
    stepName: 'readStep',
    status: 'completed',
    terminal: { terminal: 'completed' },
    metrics: fixture.readMetrics,
  })
  later(() => streamAnswer(mockTurn, fixture.readAnswer))
}

export function mockDecideApproval(input: ApprovalDecisionInput): null {
  const read = assistantState.reads.get(input.approvalId)
  if (!read) throw new Error(NO_LONGER_PENDING_MESSAGE)
  const pending = read.operation.state.state === 'awaitingApproval'
  if (!pending) throw new Error(NO_LONGER_PENDING_MESSAGE)
  emitAssistant(read.mockTurn, {
    kind: 'approvalResolved',
    approvalId: input.approvalId,
    resolution: input.decision === 'approve' ? 'approved' : 'rejected',
  })
  if (input.decision === 'reject') assistantState.reads.delete(input.approvalId)
  settleRead(read, input.decision)
  return null
}

function readOfOperation(operationId: string): PendingRead | undefined {
  return [...assistantState.reads.values()].find(
    (read) => read.operation.operationId === operationId
  )
}

export function mockStopOperation(operationId: string): boolean {
  const remoteCall = assistantState.remoteCalls.get(operationId)
  if (remoteCall) return stopRemoteCall(remoteCall)
  const read = readOfOperation(operationId)
  if (!read) return false
  const stopping: OperationSnapshot = { ...read.operation, state: { state: 'stopping' } }
  read.operation = stopping
  emitAssistant(read.mockTurn, { kind: 'operationUpdated', operation: stopping })
  if (readMockWindowFlag('__mockAiStopFails__')) {
    read.operation = { ...stopping, state: { state: 'stopFailed', message: STOP_FAILED_MESSAGE } }
    later(() =>
      emitAssistant(read.mockTurn, { kind: 'operationUpdated', operation: read.operation })
    )
    return true
  }
  assistantState.reads.delete(read.approval.approvalId)
  later(() => {
    finishOperationStep(read.mockTurn, stopping, {
      stepName: 'readStep',
      status: 'cancelled',
      terminal: { terminal: 'stopped' },
      metrics: getStaticFixture('aiChat').stoppedMetrics,
    })
    finishTurn(read.mockTurn, null)
  })
  return true
}

export function mockStopTurn(key: ChatKey): boolean {
  const chat = chatOf(key)
  const mockTurn = chat.activeTurn ? assistantState.turns.get(chat.activeTurn) : undefined
  if (!mockTurn) return false
  for (const [approvalId, read] of assistantState.reads) {
    if (read.mockTurn === mockTurn) assistantState.reads.delete(approvalId)
  }
  later(() => finishTurn(mockTurn, null))
  return true
}
