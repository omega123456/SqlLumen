import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { AI_CHAT_FIXTURE } from '../../playwright-fixtures/ai-chat'
import {
  playwrightIpcMockHandler,
  resetPlaywrightSessionAllocator,
} from '../../../lib/playwright-ipc-mock'
import {
  ASSISTANT_EVENT_NAME,
  type AssistantEvent,
  type SessionSnapshot,
} from '../../../lib/ai-commands'
import {
  ASSISTANT_EVENT_HANDLER_ID,
  FAILED_TURN,
  HELD_REMOTE_CALL_DETAILS,
} from './playwright-ipc-mock.fixtures'
import {
  FIRST_PLAYWRIGHT_SESSION_ID,
  SECOND_PLAYWRIGHT_SESSION_ID,
  THIRD_PLAYWRIGHT_SESSION_ID,
  PLUGIN_EVENT_LISTEN_COMMAND,
  PLUGIN_EVENT_UNLISTEN_COMMAND,
  invokeMock,
  clearPlaywrightMockState,
} from './test-helpers'

describe('playwrightIpcMockHandler', () => {
  afterEach(() => {
    clearPlaywrightMockState()
  })

  describe('assistant session and turn simulation', () => {
    interface EmittedAssistantEvent {
      event: string
      payload: AssistantEvent
    }

    type MockAiWindow = typeof window & {
      __mockAiThinking__?: boolean
      __mockAiError__?: boolean
      __mockAiDocument__?: boolean
      __mockAiHoldRead__?: boolean
      __mockAiReadExtension__?: boolean
      __mockAiHoldRemoteCall__?: boolean
      __mockAiStopFails__?: boolean
      __TAURI_INTERNALS__: { runCallback: (id: number, data: EmittedAssistantEvent) => void }
    }

    type RunCallbackMock = Mock<(id: number, data: EmittedAssistantEvent) => void>

    function mockAiWindow(): MockAiWindow {
      return window as MockAiWindow
    }

    function emittedKinds(runCallback: RunCallbackMock): string[] {
      return runCallback.mock.calls.map(([, data]) => data.payload.payload.kind)
    }

    function lastEmittedKind(runCallback: RunCallbackMock): string | undefined {
      const kinds = emittedKinds(runCallback)
      return kinds[kinds.length - 1]
    }

    function startSessionChat(): { session: string; chat: string } {
      const initial = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      const created = invokeMock<SessionSnapshot>('assistant_create_chat', {
        payload: { session: initial.session, title: null },
      })
      return { session: created.session, chat: created.chats[0].chat }
    }

    let runCallback: RunCallbackMock

    beforeEach(() => {
      vi.useFakeTimers()
      runCallback = vi.fn<(id: number, data: EmittedAssistantEvent) => void>()
      vi.spyOn(mockAiWindow().__TAURI_INTERNALS__, 'runCallback').mockImplementation(runCallback)
      playwrightIpcMockHandler(PLUGIN_EVENT_LISTEN_COMMAND, {
        event: ASSISTANT_EVENT_NAME,
        handler: ASSISTANT_EVENT_HANDLER_ID,
      })
    })

    afterEach(() => {
      playwrightIpcMockHandler(PLUGIN_EVENT_UNLISTEN_COMMAND, {
        event: ASSISTANT_EVENT_NAME,
        eventId: ASSISTANT_EVENT_HANDLER_ID,
      })
      delete mockAiWindow().__mockAiThinking__
      delete mockAiWindow().__mockAiError__
      delete mockAiWindow().__mockAiDocument__
      delete mockAiWindow().__mockAiHoldRead__
      delete mockAiWindow().__mockAiReadExtension__
      delete mockAiWindow().__mockAiHoldRemoteCall__
      delete mockAiWindow().__mockAiStopFails__
      vi.restoreAllMocks()
      vi.useRealTimers()
    })

    it('streams tool evidence, text deltas and turnFinished for schema-only turns', () => {
      const { session, chat } = startSessionChat()

      invokeMock('assistant_send_turn', {
        payload: {
          session: session,
          chat: chat,
          question: 'Why are deliveries failing?',
          attachment: null,
        },
      })
      vi.runAllTimers()

      const kinds = emittedKinds(runCallback)
      expect(kinds[0]).toBe('turnStarted')
      expect(kinds).toContain('toolCallStarted')
      expect(kinds).toContain('toolCallFinished')
      expect(kinds).toContain('textDelta')
      expect(lastEmittedKind(runCallback)).toBe('turnFinished')
    })

    it('emits thinkingDelta and document excerpts when configured, or failed outcome on error', () => {
      const { session, chat } = startSessionChat()
      mockAiWindow().__mockAiThinking__ = true
      mockAiWindow().__mockAiDocument__ = true

      invokeMock('assistant_send_turn', {
        payload: { session: session, chat: chat, question: 'Inspect handbook', attachment: null },
      })
      vi.runAllTimers()
      expect(emittedKinds(runCallback)).toContain('thinkingDelta')

      runCallback.mockClear()
      mockAiWindow().__mockAiError__ = true
      invokeMock('assistant_send_turn', {
        payload: { session: session, chat: chat, question: 'Fail now', attachment: null },
      })
      vi.runAllTimers()

      const lastPayload =
        runCallback.mock.calls[runCallback.mock.calls.length - 1][1].payload.payload
      expect(lastPayload).toEqual(FAILED_TURN)
    })

    it('simulates an automatic read timing out before requesting extension approval', () => {
      const { session, chat } = startSessionChat()
      invokeMock('assistant_set_chat_access', {
        payload: {
          session: session,
          chat: chat,
          overrides: { allowSelect: 'on', requireApproval: 'off' },
        },
      })
      mockAiWindow().__mockAiReadExtension__ = true

      invokeMock('assistant_send_turn', {
        payload: { session: session, chat: chat, question: 'Count failures', attachment: null },
      })
      vi.runAllTimers()

      const snapshot = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      const [approval] = snapshot.pendingApprovals
      expect(approval.request).toEqual({
        ...AI_CHAT_FIXTURE.extensionApproval,
        identity: approval.request.identity,
      })
      expect(snapshot.operations[0].details.timeLimitSeconds).toBe(
        AI_CHAT_FIXTURE.extensionApproval.extension?.requestedSeconds
      )
      const readEvents = runCallback.mock.calls.map(([, event]) => event.payload.payload)
      const firstFinish = readEvents.find((event) => event.kind === 'operationFinished')
      expect(firstFinish?.terminal.terminal).toBe('timedOut')
      expect(firstFinish?.metrics).toEqual(AI_CHAT_FIXTURE.timedOutMetrics)
      expect(lastEmittedKind(runCallback)).toBe('approvalRequested')

      invokeMock('assistant_decide_approval', {
        payload: {
          approvalId: approval.approvalId,
          session: session,
          chat: chat,
          fingerprint: approval.fingerprint,
          decision: 'approve',
        },
      })
      vi.runAllTimers()

      const completed = runCallback.mock.calls
        .map(([, event]) => event.payload.payload)
        .filter((event) => event.kind === 'operationFinished')
        .find((event) => event.terminal.terminal === 'completed')
      expect(completed?.metrics).toEqual(AI_CHAT_FIXTURE.extensionMetrics)
      expect(lastEmittedKind(runCallback)).toBe('turnFinished')
    })

    it('handles read approval, failed stop retry, and stop cancellation', () => {
      const { session, chat } = startSessionChat()
      invokeMock('assistant_set_chat_access', {
        payload: {
          session: session,
          chat: chat,
          overrides: { allowSelect: 'on', requireApproval: 'inherit' },
        },
      })
      mockAiWindow().__mockAiHoldRead__ = true
      mockAiWindow().__mockAiStopFails__ = true

      invokeMock('assistant_send_turn', {
        payload: { session: session, chat: chat, question: 'Count failures', attachment: null },
      })
      vi.runAllTimers()

      const withApproval = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      const approval = withApproval.pendingApprovals[0]
      invokeMock('assistant_decide_approval', {
        payload: {
          approvalId: approval.approvalId,
          session: session,
          chat: chat,
          fingerprint: approval.fingerprint,
          decision: 'approve',
        },
      })
      vi.runAllTimers()

      const running = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      const operationId = running.operations[0].operationId
      expect(
        playwrightIpcMockHandler('assistant_stop_operation', { operationId: operationId })
      ).toBe(true)
      vi.runAllTimers()

      const failedStop = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      expect(failedStop.operations[0].state.state).toBe('stopFailed')

      mockAiWindow().__mockAiStopFails__ = false
      expect(
        playwrightIpcMockHandler('assistant_stop_operation', { operationId: operationId })
      ).toBe(true)
      vi.runAllTimers()
      const afterStop = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      expect(afterStop.operations).toEqual([])
    })

    it('holds a remote tool call until it is stopped', () => {
      const { session, chat } = startSessionChat()
      mockAiWindow().__mockAiHoldRemoteCall__ = true
      invokeMock('assistant_send_turn', {
        payload: { session: session, chat: chat, question: 'Find incidents', attachment: null },
      })
      vi.runAllTimers()

      const running = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      expect(running.operations.map((operation) => operation.details)).toEqual([
        HELD_REMOTE_CALL_DETAILS,
      ])
      const operationId = running.operations[0].operationId
      expect(
        playwrightIpcMockHandler('assistant_stop_operation', { operationId: operationId })
      ).toBe(true)
      vi.runAllTimers()
      const afterStop = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
        connectionId: FIRST_PLAYWRIGHT_SESSION_ID,
      })
      expect(afterStop.operations).toEqual([])
    })
  })

  describe('open_connection session allocation', () => {
    beforeEach(() => {
      resetPlaywrightSessionAllocator()
    })

    afterEach(() => {
      resetPlaywrightSessionAllocator()
    })

    it('allocates distinct sequential session IDs and resets cleanly', () => {
      const first = invokeMock<{ sessionId: string; serverVersion: string }>('open_connection', {
        payload: { connectionId: 'conn-playwright-1' },
      })
      const second = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })
      const third = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })

      expect(first.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
      expect(first.serverVersion).toBe('8.0.33-mock')
      expect(Object.keys(first).sort()).toEqual(['lastConnectedAt', 'serverVersion', 'sessionId'])
      expect(second.sessionId).toBe(SECOND_PLAYWRIGHT_SESSION_ID)
      expect(third.sessionId).toBe(THIRD_PLAYWRIGHT_SESSION_ID)

      resetPlaywrightSessionAllocator()
      const afterReset = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })
      expect(afterReset.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
    })
  })
})
