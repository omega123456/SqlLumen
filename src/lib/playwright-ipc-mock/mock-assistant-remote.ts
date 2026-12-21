import type { OperationSnapshot } from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'
import {
  assistantState,
  emitAssistant,
  finishToolStep,
  finishTurn,
  identityFor,
  later,
  nextId,
  type MockTurn,
  type PendingRemoteCall,
} from './mock-assistant-state'

export function holdRemoteCall(mockTurn: MockTurn): void {
  const fixture = getStaticFixture('aiChat')
  const step = fixture.remoteStep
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
    identity: identityFor(mockTurn, step.callId),
    details: {
      kind: 'remoteCall',
      label: fixture.remoteToolName,
      target: step.target,
      statement: null,
      boundValues: [],
    },
    state: { state: 'running' },
  }
  assistantState.remoteCalls.set(operation.operationId, { operation, mockTurn })
  emitAssistant(mockTurn, { kind: 'operationUpdated', operation: operation })
}

export function stopRemoteCall({ operation, mockTurn }: PendingRemoteCall): boolean {
  assistantState.remoteCalls.delete(operation.operationId)
  const stopping: OperationSnapshot = { ...operation, state: { state: 'stopping' } }
  emitAssistant(mockTurn, { kind: 'operationUpdated', operation: stopping })
  later(() => {
    const terminal = { terminal: 'stopped' as const }
    emitAssistant(mockTurn, {
      kind: 'operationFinished',
      operationId: operation.operationId,
      identity: operation.identity,
      terminal: terminal,
    })
    finishToolStep(mockTurn, {
      stepName: 'remoteStep',
      status: 'cancelled',
      operation: {
        operationId: operation.operationId,
        details: operation.details,
        terminal: terminal,
      },
    })
    finishTurn(mockTurn, null)
  })
  return true
}
