import { ipc } from '../../ipc-mock'
import { expect, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import type { AiChatRequest, AiMessage } from '../../../lib/ai-commands'
import type { RetrievalHints, SchemaIndexStatus } from '../../../lib/schema-index-commands'
import { useAiStore } from '../../../stores/ai-store'
import type { TabAiState } from '../../../stores/ai-store'
import { useQueryStore } from '../../../stores/query-store'
import { useAiFeedbackStore } from '../../../stores/ai-feedback-store'
import { useSchemaIndexStore } from '../../../stores/schema-index-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useToastStore, _resetToastTimeoutsForTests } from '../../../stores/toast-store'
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_QUERY_EXPANSION,
  DEFAULT_SEMANTIC_CHUNKS,
} from './store.fixtures'

export interface MockIndexStatus {
  status: SchemaIndexStatus['status']
  tablesDone: number
  tablesTotal: number
  lastBuildTimestamp: number
}

export interface QueryExpandRequestArg {
  userMessage: string
  conversationContext?: string
  [key: string]: unknown
}

export function defaultIndexStatus(): MockIndexStatus {
  return {
    status: 'ready',
    tablesDone: 0,
    tablesTotal: 0,
    lastBuildTimestamp: Date.now(),
  }
}

export const mockSendAiChat = vi
  .fn<(request: AiChatRequest) => Promise<void>>()
  .mockResolvedValue(undefined)

export const mockCancelAiStream = vi
  .fn<(streamId: string) => Promise<void>>()
  .mockResolvedValue(undefined)

export const mockAiQueryExpand = vi
  .fn<(request: QueryExpandRequestArg) => Promise<typeof DEFAULT_QUERY_EXPANSION>>()
  .mockResolvedValue(DEFAULT_QUERY_EXPANSION)

export const mockSemanticSearch = vi
  .fn<
    (
      sessionId: string,
      queries: string[],
      hints?: RetrievalHints
    ) => Promise<typeof DEFAULT_SEMANTIC_CHUNKS>
  >()
  .mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)

export const mockSearchMemories = vi
  .fn<(payload: Record<string, unknown>) => Promise<unknown[]>>()
  .mockResolvedValue([])

export interface AiStoreFakeState {
  settings: Record<string, string>
  pendingChanges: Record<string, string>
  indexStatus: MockIndexStatus
}

export const aiStoreFakeState: AiStoreFakeState = {
  settings: { ...DEFAULT_AI_SETTINGS },
  pendingChanges: {},
  indexStatus: defaultIndexStatus(),
}

export const SCHEMA_SESSION_ID = TEST_CONNECTION_ID

export function setSchemaIndexStatus(sessionId: string, status: MockIndexStatus): void {
  aiStoreFakeState.indexStatus = status
  useSchemaIndexStore.setState({
    connections: {
      [sessionId]: {
        status: status.status,
        phase: status.status === 'building' ? 'embedding' : null,
        tablesDone: status.tablesDone,
        tablesTotal: status.tablesTotal,
        lastBuildTimestamp: status.lastBuildTimestamp,
      },
    },
    profileToSessions: { 'profile-1': [sessionId] },
    sessionToProfile: { [sessionId]: 'profile-1' },
  })
}

export function resetStores(): void {
  useAiStore.setState(useAiStore.getInitialState(), true)
  useAiFeedbackStore.setState(useAiFeedbackStore.getInitialState(), true)
  useQueryStore.setState(useQueryStore.getInitialState(), true)
  useSchemaIndexStore.setState(useSchemaIndexStore.getInitialState(), true)
  resetSettingsStore(aiStoreFakeState.settings)
  useSettingsStore.setState({ pendingChanges: aiStoreFakeState.pendingChanges })
  useToastStore.setState({ toasts: [] })
  _resetToastTimeoutsForTests()
}

export function systemMessagesOf(messages: AiMessage[]): AiMessage[] {
  return messages.filter((message) => message.role === 'system')
}

export function getTab(tabId: string): TabAiState | undefined {
  return useAiStore.getState().tabs[tabId]
}

export function requireTab(tabId: string): TabAiState {
  return requireDefined(useAiStore.getState().tabs[tabId], `AI tab ${tabId}`)
}

export function requireActiveStreamId(tabId: string): string {
  return requireDefined(requireTab(tabId).activeStreamId, `activeStreamId for ${tabId}`)
}

export async function waitForChatPrompts(expectedLastUserPrompts: string[]): Promise<void> {
  await vi.waitFor(() => {
    const lastUserPrompts = mockSendAiChat.mock.calls.map((call) => {
      const messages = call[0].messages
      return messages[messages.length - 1]?.content
    })
    expect(lastUserPrompts).toEqual(expectedLastUserPrompts)
  })
}

export function expectSemanticSearchPrompts(expectedPrimaryQueries: string[]): void {
  const actual = mockSemanticSearch.mock.calls.map((call) => ({
    sessionId: call[0],
    primaryQuery: call[1][0],
  }))
  expect(actual).toEqual(
    expectedPrimaryQueries.map((primaryQuery) => ({
      sessionId: TEST_CONNECTION_ID,
      primaryQuery: primaryQuery,
    }))
  )
}

export async function waitForSemanticSearchPrompts(
  expectedPrimaryQueries: string[]
): Promise<void> {
  await vi.waitFor(() => {
    expectSemanticSearchPrompts(expectedPrimaryQueries)
  })
}

export async function waitForQueryExpandMessages(expectedSubstrings: string[]): Promise<void> {
  await vi.waitFor(() => {
    const calls = mockAiQueryExpand.mock.calls.map((call) => call[0])
    expect(calls).toEqual(
      expectedSubstrings.map((substring) =>
        expect.objectContaining({ userMessage: expect.stringContaining(substring) })
      )
    )
  })
}

export function cleanUpAiStoreTest(): void {
  vi.restoreAllMocks()
}

export function setUpAiStoreTest(): void {
  aiStoreFakeState.settings = { ...DEFAULT_AI_SETTINGS }
  aiStoreFakeState.pendingChanges = {}
  resetStores()
  vi.clearAllMocks()
  mockSendAiChat.mockResolvedValue(undefined)
  mockCancelAiStream.mockResolvedValue(undefined)
  mockAiQueryExpand.mockResolvedValue(DEFAULT_QUERY_EXPANSION)
  mockSemanticSearch.mockResolvedValue(DEFAULT_SEMANTIC_CHUNKS)
  aiStoreFakeState.indexStatus = defaultIndexStatus()
  mockSearchMemories.mockResolvedValue([])
  ipc.overrideArgs<{ request: AiChatRequest }>('ai_chat', (args) => mockSendAiChat(args.request))
  ipc.overrideArgs<{ streamId: string }>('ai_cancel', (args) => mockCancelAiStream(args.streamId))
  ipc.overrideArgs<{ req: QueryExpandRequestArg }>('ai_query_expand', (args) =>
    mockAiQueryExpand(args.req)
  )
  ipc.overridePayload<{ sessionId: string; queries: string[]; hints?: RetrievalHints }>(
    'semantic_search',
    (payload) => mockSemanticSearch(payload.sessionId, payload.queries, payload.hints)
  )
  ipc.overridePayload('search_memories', (payload) => mockSearchMemories(payload))
  ipc.override('get_all_settings', () => ({ ...aiStoreFakeState.settings }))
  ipc.override('get_setting', (args) => {
    const key = String(args?.key ?? '')
    return aiStoreFakeState.settings[key] ?? null
  })
  ipc.override('get_index_status', () => ({ status: aiStoreFakeState.indexStatus.status }))
  setSchemaIndexStatus(SCHEMA_SESSION_ID, aiStoreFakeState.indexStatus)
}
