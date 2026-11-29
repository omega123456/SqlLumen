import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import {
  playwrightIpcMockHandler,
  resetPlaywrightSessionAllocator,
} from '../../../lib/playwright-ipc-mock'
import { STREAM_EVENT_HANDLERS } from './playwright-ipc-mock.fixtures'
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

  describe('ai_chat streaming simulation', () => {
    interface EmittedAiEvent {
      event: string
      payload: { kind: string; content: string }
    }

    type MockAiWindow = typeof window & {
      __mockAiThinking__?: boolean
      __mockAiError__?: boolean
      __TAURI_INTERNALS__: { runCallback: (id: number, data: EmittedAiEvent) => void }
    }

    type RunCallbackMock = Mock<(id: number, data: EmittedAiEvent) => void>

    function mockAiWindow(): MockAiWindow {
      return window as MockAiWindow
    }

    function lastOf(events: string[]): string | undefined {
      return events[events.length - 1]
    }

    function listenToStreamEvents(): void {
      for (const [eventName, handlerId] of Object.entries(STREAM_EVENT_HANDLERS)) {
        playwrightIpcMockHandler(PLUGIN_EVENT_LISTEN_COMMAND, {
          event: eventName,
          handler: handlerId,
        })
      }
    }

    function unlistenStreamEvents(): void {
      for (const [eventName, handlerId] of Object.entries(STREAM_EVENT_HANDLERS)) {
        playwrightIpcMockHandler(PLUGIN_EVENT_UNLISTEN_COMMAND, {
          event: eventName,
          eventId: handlerId,
        })
      }
    }

    function emittedEvents(runCallback: RunCallbackMock): string[] {
      return runCallback.mock.calls.map(([, data]) => data.event)
    }

    let runCallback: RunCallbackMock

    beforeEach(() => {
      vi.useFakeTimers()
      runCallback = vi.fn<(id: number, data: EmittedAiEvent) => void>()
      vi.spyOn(mockAiWindow().__TAURI_INTERNALS__, 'runCallback').mockImplementation(runCallback)
      listenToStreamEvents()
    })

    afterEach(() => {
      unlistenStreamEvents()
      delete mockAiWindow().__mockAiThinking__
      delete mockAiWindow().__mockAiError__
      vi.restoreAllMocks()
      vi.useRealTimers()
    })

    it('streams content chunks and then a done event', () => {
      playwrightIpcMockHandler('ai_chat', { request: { streamId: 'stream-content' } })
      vi.runAllTimers()

      const events = emittedEvents(runCallback)
      expect(events[0]).toBe('ai-stream-chunk')
      expect(lastOf(events)).toBe('ai-stream-done')
    })

    it('streams a thinking chunk before the content when thinking is simulated', () => {
      mockAiWindow().__mockAiThinking__ = true

      playwrightIpcMockHandler('ai_chat', { request: { streamId: 'stream-thinking' } })
      vi.runAllTimers()

      const firstPayload = runCallback.mock.calls[0][1]
      expect(firstPayload.payload.kind).toBe('thinking')
      expect(lastOf(emittedEvents(runCallback))).toBe('ai-stream-done')
    })

    it('emits a stream error when the AI error is simulated', () => {
      mockAiWindow().__mockAiError__ = true

      playwrightIpcMockHandler('ai_chat', { request: {} })
      vi.runAllTimers()

      expect(runCallback).toHaveBeenCalledWith(STREAM_EVENT_HANDLERS['ai-stream-error'], {
        event: 'ai-stream-error',
        payload: {
          streamId: 'mock-stream-id',
          error: 'Connection refused: unable to reach AI endpoint',
        },
      })
    })
  })

  describe('open_connection session allocation', () => {
    beforeEach(() => {
      resetPlaywrightSessionAllocator()
    })

    afterEach(() => {
      resetPlaywrightSessionAllocator()
    })

    it('returns session-playwright-1 for the first open_connection call', () => {
      const result = invokeMock<{ sessionId: string; serverVersion: string }>('open_connection', {
        payload: {
          connectionId: 'conn-playwright-1',
        },
      })

      expect(result.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
      expect(result.serverVersion).toBe('8.0.33-mock')
    })

    it('allocates distinct sequential session IDs for repeated open_connection calls', () => {
      const first = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })
      const second = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })
      const third = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })

      expect(first.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
      expect(second.sessionId).toBe(SECOND_PLAYWRIGHT_SESSION_ID)
      expect(third.sessionId).toBe(THIRD_PLAYWRIGHT_SESSION_ID)
    })

    it('preserves the unchanged response shape across allocations', () => {
      const result = invokeMock('open_connection', { payload: {} })
      expect(Object.keys(result).sort()).toEqual(['lastConnectedAt', 'serverVersion', 'sessionId'])
    })

    it('resets the allocator so a fresh page load starts at session-playwright-1', () => {
      playwrightIpcMockHandler('open_connection', { payload: {} })
      playwrightIpcMockHandler('open_connection', { payload: {} })

      resetPlaywrightSessionAllocator()

      const afterReset = invokeMock<{ sessionId: string }>('open_connection', { payload: {} })
      expect(afterReset.sessionId).toBe(FIRST_PLAYWRIGHT_SESSION_ID)
    })
  })
})
