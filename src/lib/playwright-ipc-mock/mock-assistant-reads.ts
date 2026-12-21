import type {
  ApprovalDecisionInput,
  ApprovalRequest,
  ApprovalSnapshot,
  ChatKey,
  OperationSnapshot,
  OperationState,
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
  startToolStep,
  streamAnswer,
  type MockTurn,
  type PendingRead,
  type ReviewedReadStepName,
  type StepName,
} from './mock-assistant-state'
import { stopRemoteCall } from './mock-assistant-remote'

const NO_LONGER_PENDING_MESSAGE = 'The approval request is no longer pending'

interface ReadSetup {
  state: OperationState
  request: Omit<ApprovalRequest, 'identity'>
}

function beginRead(
  mockTurn: MockTurn,
  stepName: StepName,
  { state, request }: ReadSetup
): OperationSnapshot {
  const step = startToolStep(mockTurn, stepName)
  const fixture = getStaticFixture('aiChat')
  const timeLimit = request.extension?.requestedSeconds ?? fixture.readTimeLimitSeconds
  const operation: OperationSnapshot = {
    operationId: nextId('operation'),
    identity: identityFor(mockTurn, step.callId),
    details: {
      kind: 'query',
      label: step.tool,
      target: step.target,
      statement: request.statement,
      boundValues: request.boundValues,
      timeLimitSeconds: timeLimit,
    },
    state: state,
  }
  emitAssistant(mockTurn, { kind: 'operationUpdated', operation: operation })
  return operation
}

function requestApproval(
  mockTurn: MockTurn,
  stepName: ReviewedReadStepName,
  request: ReadSetup['request']
): void {
  const operation = beginRead(mockTurn, stepName, {
    state: { state: 'awaitingApproval' },
    request: request,
  })
  const approval: ApprovalSnapshot = {
    approvalId: nextId('approval'),
    fingerprint: nextId('fingerprint'),
    request: { ...request, identity: operation.identity },
  }
  assistantState.reads.set(approval.approvalId, { stepName, approval, operation, mockTurn })
  emitAssistant(mockTurn, { kind: 'approvalRequested', approval: approval })
}

function timeOutFirstRead(mockTurn: MockTurn): void {
  const fixture = getStaticFixture('aiChat')
  const operation = beginRead(mockTurn, 'timedOutReadStep', {
    state: { state: 'running' },
    request: fixture.approval,
  })
  finishOperationStep(mockTurn, operation, {
    stepName: 'timedOutReadStep',
    status: 'timedOut',
    terminal: { terminal: 'timedOut' },
    metrics: fixture.timedOutMetrics,
  })
  requestApproval(mockTurn, 'extensionReadStep', fixture.extensionApproval)
}

export function requestRead(mockTurn: MockTurn): void {
  const requireApproval = mockTurn.chat.access?.effective.requireApproval
  const simulatesExtension = readMockWindowFlag('__mockAiReadExtension__') && !requireApproval
  if (simulatesExtension) {
    timeOutFirstRead(mockTurn)
    return
  }
  requestApproval(mockTurn, 'readStep', getStaticFixture('aiChat').approval)
}

function settleRead(read: PendingRead, decision: 'approve' | 'reject'): void {
  const { mockTurn, operation } = read
  const fixture = getStaticFixture('aiChat')
  if (decision === 'reject') {
    finishOperationStep(mockTurn, operation, {
      stepName: read.stepName,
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
  const isExtension = read.stepName === 'extensionReadStep'
  finishOperationStep(mockTurn, operation, {
    stepName: read.stepName,
    status: 'completed',
    terminal: { terminal: 'completed' },
    metrics: isExtension ? fixture.extensionMetrics : fixture.readMetrics,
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
      stepName: read.stepName,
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
