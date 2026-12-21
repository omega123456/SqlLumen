import { mockUserSkill } from './mock-assistant-instructions'
import type {
  AccessDefaults,
  ChatAccessRequest,
  ChatAccessSnapshot,
  ChatKey,
  ChatReasoningRequest,
  CreateChatRequest,
  ReasoningLevel,
  SendTurnRequest,
  SessionSnapshot,
} from '../ai-commands'
import { EMPTY_CHAT_CONTEXT } from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'
import { readMockWindowFlag } from './mock-session-state'
import { AI_STEPS_DEFAULT } from '../../stores/settings-store'
import { requestRead } from './mock-assistant-reads'
import { holdRemoteCall } from './mock-assistant-remote'
import {
  CHAT_TITLE_LIMIT,
  MOCK_CHAT_CREATED_AT,
  NEW_CHAT_TITLE,
  accessFor,
  assistantState,
  chatOf,
  connectionOfSession,
  currentDefaults,
  emitAssistant,
  ensureSession,
  later,
  nextId,
  refreshedAccess,
  resetMockAssistantState,
  runToolStep,
  streamAnswer,
  type MockTurn,
} from './mock-assistant-state'

export function mockSessionSnapshot(connectionId: string): SessionSnapshot {
  const snapshot = ensureSession(connectionId)
  const reads = [...assistantState.reads.values()].filter(
    (read) => read.mockTurn.connectionId === connectionId
  )
  const remoteCalls = [...assistantState.remoteCalls.values()].filter(
    (remoteCall) => remoteCall.mockTurn.connectionId === connectionId
  )
  return {
    ...snapshot,
    lastSequence: assistantState.sequence,
    chats: snapshot.chats.map(refreshedAccess),
    pendingApprovals: reads.map((read) => read.approval),
    operations: [...reads, ...remoteCalls].map((pending) => pending.operation),
  }
}

export function mockCreateChat({ session }: CreateChatRequest): SessionSnapshot {
  const connectionId = connectionOfSession(session)
  ensureSession(connectionId).chats.push({
    chat: nextId('chat'),
    title: NEW_CHAT_TITLE,
    createdAt: MOCK_CHAT_CREATED_AT,
    access: accessFor({ allowSelect: 'inherit', requireApproval: 'inherit' }),
    reasoning: null,
    activeTurn: null,
    attachment: null,
    transcript: { exchanges: [] },
    summary: null,
    context: EMPTY_CHAT_CONTEXT,
    results: [],
  })
  return mockSessionSnapshot(connectionId)
}

export function mockDeleteChat(key: ChatKey): SessionSnapshot {
  const connectionId = connectionOfSession(key.session)
  const snapshot = ensureSession(connectionId)
  chatOf(key)
  snapshot.chats = snapshot.chats.filter((chat) => chat.chat !== key.chat)
  return mockSessionSnapshot(connectionId)
}

export function mockSetChatAccess(request: ChatAccessRequest): ChatAccessSnapshot {
  const chat = chatOf(request)
  chat.access = accessFor(request.overrides)
  return chat.access
}

export function mockSetChatReasoning(request: ChatReasoningRequest): ReasoningLevel | null {
  const chat = chatOf(request)
  chat.reasoning = request.reasoning
  return chat.reasoning
}

export function mockAccessDefaults(): AccessDefaults {
  return currentDefaults()
}

export function mockSetAccessDefaults(defaults: AccessDefaults): AccessDefaults {
  assistantState.defaults = { ...defaults }
  return defaults
}

function runScriptedToolSteps(mockTurn: MockTurn): void {
  if (readMockWindowFlag('__mockAiGroupedSteps__')) runToolStep(mockTurn, 'searchStep')
  runToolStep(mockTurn, 'schemaStep')
  if (readMockWindowFlag('__mockAiGroupedSteps__')) runToolStep(mockTurn, 'detailStep')
  if (readMockWindowFlag('__mockAiDocument__')) runToolStep(mockTurn, 'documentStep')
}

function runTurnScript(mockTurn: MockTurn): void {
  emitAssistant(mockTurn, {
    kind: 'turnStarted',
    question: mockTurn.question,
    ...(mockTurn.skill ? { skill: mockTurn.skill } : {}),
  })
  if (readMockWindowFlag('__mockAiError__')) {
    failTurn(mockTurn)
    return
  }
  if (readMockWindowFlag('__mockAiThinking__')) {
    const thinkingText = getStaticFixture('aiChat').thinkingText
    mockTurn.pendingThinking = thinkingText
    emitAssistant(mockTurn, { kind: 'thinkingDelta', round: 1, text: thinkingText })
  }
  runScriptedToolSteps(mockTurn)
  if (readMockWindowFlag('__mockAiHoldRemoteCall__')) {
    holdRemoteCall(mockTurn)
    return
  }
  const access = mockTurn.chat.access?.effective
  if (access?.allowSelect) {
    requestRead(mockTurn)
    return
  }
  later(() => streamAnswer(mockTurn, getStaticFixture('aiChat').responseText))
}

function failTurn(mockTurn: MockTurn): void {
  mockTurn.chat.activeTurn = null
  assistantState.turns.delete(mockTurn.turn)
  emitAssistant(mockTurn, {
    kind: 'turnFinished',
    outcome: 'failed',
    finalRound: 0,
    roundLimit: Number(AI_STEPS_DEFAULT),
    readSummary: mockTurn.readSummary,
    error: getStaticFixture('aiChat').errorMessage,
  })
}

function titleFrom(question: string): string {
  const firstLine = question.split('\n')[0].trim()
  return firstLine.length <= CHAT_TITLE_LIMIT
    ? firstLine
    : `${firstLine.slice(0, CHAT_TITLE_LIMIT)}…`
}

function requestedSkill(request: SendTurnRequest) {
  if (!request.skill) return undefined
  const openedProfileId = getStaticFixture('savedConnection').id
  const skill = mockUserSkill(openedProfileId, request.skill)
  if (!skill) throw new Error(`No skill named /${request.skill} for this connection`)
  return {
    callId: nextId('call'),
    name: skill.name,
    scope: skill.scope,
    content: skill.body,
  }
}

function questionFor(request: SendTurnRequest): string {
  const question = request.question.trim()
  if (question) return question
  return request.skill ? `Use the /${request.skill} skill.` : question
}

export function mockSendTurn(request: SendTurnRequest) {
  const connectionId = connectionOfSession(request.session)
  const chat = chatOf(request)
  if (chat.activeTurn) throw new Error('The chat is already answering a question')
  const skill = requestedSkill(request)
  const question = questionFor(request)
  const turn = nextId('turn')
  const untitled = chat.title === NEW_CHAT_TITLE && chat.transcript.exchanges.length === 0
  if (untitled) chat.title = titleFrom(question)
  chat.activeTurn = turn
  const mockTurn: MockTurn = {
    connectionId: connectionId,
    chat: chat,
    turn: turn,
    question: question,
    ...(skill ? { skill: skill } : {}),
    pendingThinking: null,
    rounds: [],
    readSummary: { successful: 0, limited: 0, unsuccessful: 0 },
  }
  assistantState.turns.set(turn, mockTurn)
  later(() => runTurnScript(mockTurn))
  return { turn: turn, snapshot: mockSessionSnapshot(connectionId) }
}

export function mockActivity() {
  const sessions = [...assistantState.sessions.keys()].map(mockSessionSnapshot)
  return {
    lastSequence: assistantState.sequence,
    sessions: sessions.map((snapshot) => ({
      session: snapshot.session,
      info: snapshot.info,
      chats: snapshot.chats.map((chat) => ({
        chat: chat.chat,
        title: chat.title,
        activeTurn: chat.activeTurn,
      })),
    })),
    pendingApprovals: sessions.flatMap((snapshot) => snapshot.pendingApprovals),
    operations: sessions.flatMap((snapshot) => snapshot.operations),
  }
}

export function resetMockAssistant(): void {
  resetMockAssistantState()
}
