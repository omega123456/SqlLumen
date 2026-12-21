import type {
  AccessDefaults,
  AccessOverrides,
  ApprovalSnapshot,
  AssistantEventPayload,
  CallIdentity,
  ChatAccessSnapshot,
  ChatKey,
  ChatSnapshot,
  OperationMetrics,
  OperationRecord,
  OperationSnapshot,
  OperationTerminal,
  ReadSummary,
  SessionSnapshot,
  SkillInvocation,
  TranscriptTurn,
  TurnEndRecord,
} from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'
import type { PlaywrightAssistantToolStep } from '../../tests/playwright-fixtures/ai-chat'
import { AI_STEPS_DEFAULT } from '../../stores/settings-store'
import { emitMockEvent } from './mock-events'

export const ASSISTANT_EVENT = 'assistant-event'
export const STEP_DELAY_MS = 10
export const NEW_CHAT_TITLE = 'New chat'
export const CHAT_TITLE_LIMIT = 48
export const MOCK_CHAT_CREATED_AT = '2026-12-14T09:00:00.000000+00:00'
export const STOP_FAILED_MESSAGE = 'The server did not confirm the stop.'

export interface MockTurn {
  connectionId: string
  chat: ChatSnapshot
  turn: string
  question: string
  skill?: SkillInvocation
  pendingThinking: string | null
  rounds: TranscriptTurn[]
  turnEnd?: TurnEndRecord
  readSummary: ReadSummary
}

export interface PendingRemoteCall {
  operation: OperationSnapshot
  mockTurn: MockTurn
}

export type ReviewedReadStepName = 'readStep' | 'extensionReadStep'

export interface PendingRead {
  stepName: ReviewedReadStepName
  approval: ApprovalSnapshot
  operation: OperationSnapshot
  mockTurn: MockTurn
}

interface MockAssistantState {
  sequence: number
  counter: number
  defaults: AccessDefaults | null
  sessions: Map<string, SessionSnapshot>
  turns: Map<string, MockTurn>
  reads: Map<string, PendingRead>
  remoteCalls: Map<string, PendingRemoteCall>
}

function freshAssistantState(): MockAssistantState {
  return {
    sequence: 0,
    counter: 0,
    defaults: null,
    sessions: new Map(),
    turns: new Map(),
    reads: new Map(),
    remoteCalls: new Map(),
  }
}

export let assistantState = freshAssistantState()

export function resetMockAssistantState(): void {
  assistantState = freshAssistantState()
}

export function nextId(prefix: string): string {
  assistantState.counter += 1
  return `${prefix}-mock-${assistantState.counter}`
}

export function currentDefaults(): AccessDefaults {
  assistantState.defaults ??= { ...getStaticFixture('aiChat').defaults }
  return assistantState.defaults
}

function resolveSetting(setting: AccessOverrides['allowSelect'], fallback: boolean): boolean {
  if (setting === 'inherit') return fallback
  return setting === 'on'
}

export function accessFor(overrides: AccessOverrides): ChatAccessSnapshot {
  const defaults = currentDefaults()
  return {
    overrides: overrides,
    defaults: defaults,
    effective: {
      schemaInspection: true,
      allowSelect: resolveSetting(overrides.allowSelect, defaults.allowSelect),
      requireApproval: resolveSetting(overrides.requireApproval, defaults.requireApproval),
    },
    revision: { global: 0, chat: 0 },
  }
}

export function emitAssistant(
  mockTurn: Pick<MockTurn, 'connectionId' | 'chat' | 'turn'>,
  payload: AssistantEventPayload
) {
  assistantState.sequence += 1
  const session = assistantState.sessions.get(mockTurn.connectionId)
  emitMockEvent(ASSISTANT_EVENT, {
    sequence: assistantState.sequence,
    session: session?.session ?? '',
    chat: mockTurn.chat.chat,
    turn: mockTurn.turn,
    payload: payload,
  })
}

export function ensureSession(connectionId: string): SessionSnapshot {
  const existing = assistantState.sessions.get(connectionId)
  if (existing) return existing
  const created: SessionSnapshot = {
    session: nextId('session'),
    info: {
      connectionId: connectionId,
      profileId: connectionId,
      label: getStaticFixture('aiChat').connectionLabel,
    },
    lastSequence: 0,
    chats: [],
    pendingApprovals: [],
    operations: [],
  }
  assistantState.sessions.set(connectionId, created)
  return created
}

export function connectionOfSession(session: string): string {
  for (const [connectionId, snapshot] of assistantState.sessions) {
    if (snapshot.session === session) return connectionId
  }
  throw new Error('The connection’s assistant session has ended')
}

export function chatOf(key: ChatKey): ChatSnapshot {
  const snapshot = ensureSession(connectionOfSession(key.session))
  const chat = snapshot.chats.find((candidate) => candidate.chat === key.chat)
  if (!chat) throw new Error('The chat no longer exists')
  return chat
}

export function refreshedAccess(chat: ChatSnapshot): ChatSnapshot {
  const overrides = chat.access?.overrides ?? { allowSelect: 'inherit', requireApproval: 'inherit' }
  return { ...chat, access: accessFor(overrides) }
}

export function identityFor(mockTurn: MockTurn, call: string): CallIdentity {
  return {
    session: ensureSession(mockTurn.connectionId).session,
    connectionId: mockTurn.connectionId,
    chat: mockTurn.chat.chat,
    turn: mockTurn.turn,
    call: call,
    poolGeneration: 1,
  }
}

export function later(step: () => void): void {
  setTimeout(step, STEP_DELAY_MS)
}

export function finishTurn(mockTurn: MockTurn, answer: string | null): void {
  const answerThinking = mockTurn.pendingThinking
  mockTurn.pendingThinking = null
  const answerTurn: TranscriptTurn | null = answer
    ? {
        kind: 'assistantText',
        ...(answerThinking ? { thinking: answerThinking } : {}),
        text: answer,
      }
    : null
  const turns: TranscriptTurn[] = answerTurn ? [...mockTurn.rounds, answerTurn] : mockTurn.rounds
  mockTurn.chat.transcript.exchanges.push({
    question: mockTurn.question,
    ...(mockTurn.skill ? { skill: mockTurn.skill } : {}),
    turns: turns,
    ...(mockTurn.turnEnd ? { turnEnd: mockTurn.turnEnd } : {}),
    readSummary: mockTurn.readSummary,
  })
  mockTurn.chat.activeTurn = null
  assistantState.turns.delete(mockTurn.turn)
  emitAssistant(mockTurn, {
    kind: 'turnFinished',
    outcome: answer ? 'answered' : 'stopped',
    finalRound: mockTurn.rounds.length,
    roundLimit: Number(AI_STEPS_DEFAULT),
    readSummary: mockTurn.readSummary,
    error: null,
  })
}

function reportAnswerContext(mockTurn: MockTurn): void {
  const context = getStaticFixture('aiChat').answerContext
  mockTurn.chat.context = context
  emitAssistant(mockTurn, { kind: 'contextChanged', context: context })
}

export function streamAnswer(mockTurn: MockTurn, answer: string): void {
  emitAssistant(mockTurn, { kind: 'textDelta', round: mockTurn.rounds.length + 1, text: answer })
  reportAnswerContext(mockTurn)
  later(() => finishTurn(mockTurn, answer))
}

export type StepName =
  | ReviewedReadStepName
  | 'timedOutReadStep'
  | 'schemaStep'
  | 'documentStep'
  | 'remoteStep'
  | 'searchStep'
  | 'detailStep'

export function startToolStep(mockTurn: MockTurn, stepName: StepName): PlaywrightAssistantToolStep {
  const step = getStaticFixture('aiChat')[stepName]
  emitAssistant(mockTurn, {
    kind: 'toolCallStarted',
    callId: step.callId,
    round: mockTurn.rounds.length + 1,
    tool: step.tool,
    label: null,
    target: step.target,
    input: step.input,
  })
  return step
}

export function runToolStep(mockTurn: MockTurn, stepName: StepName): void {
  startToolStep(mockTurn, stepName)
  finishToolStep(mockTurn, { stepName: stepName, status: 'completed' })
}

export interface StepFinish {
  stepName: StepName
  status: 'completed' | 'rejected' | 'cancelled' | 'timedOut'
  operation?: OperationRecord
}

export interface OperationEnd {
  stepName: StepName
  status: StepFinish['status']
  terminal: OperationTerminal
  metrics: OperationMetrics
}

export function finishOperationStep(
  mockTurn: MockTurn,
  operation: OperationSnapshot,
  { stepName, status, terminal, metrics }: OperationEnd
): void {
  emitAssistant(mockTurn, {
    kind: 'operationFinished',
    operationId: operation.operationId,
    identity: operation.identity,
    terminal: terminal,
    metrics: metrics,
  })
  finishToolStep(mockTurn, {
    stepName: stepName,
    status: status,
    operation: {
      operationId: operation.operationId,
      details: operation.details,
      terminal: terminal,
      metrics: metrics,
    },
  })
}

export function finishToolStep(
  mockTurn: MockTurn,
  { stepName, status, operation }: StepFinish
): void {
  const step = getStaticFixture('aiChat')[stepName]
  const roundThinking = mockTurn.pendingThinking
  mockTurn.pendingThinking = null
  if (step.tool === 'read_data') {
    const outcome = status === 'completed' ? 'successful' : 'unsuccessful'
    mockTurn.readSummary[outcome] += 1
  }
  emitAssistant(mockTurn, {
    kind: 'toolCallFinished',
    callId: step.callId,
    round: mockTurn.rounds.length + 1,
    status: status,
    message: null,
    result: status === 'completed' ? step.result : null,
  })
  mockTurn.rounds.push({
    kind: 'toolRound',
    ...(roundThinking ? { thinking: roundThinking } : {}),
    interimText: null,
    calls: [{ callId: step.callId, tool: step.tool, arguments: step.input, canonicalKey: null }],
    results: [
      {
        callId: step.callId,
        tool: step.tool,
        canonicalKey: null,
        status: status,
        content: step.resultContent,
        ...(operation ? { operation: operation } : {}),
        reference: step.result?.reference ?? null,
        completeness: 'complete',
        intact: true,
      },
    ],
  })
}
