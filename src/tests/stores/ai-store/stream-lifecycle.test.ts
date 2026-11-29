import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { requireDefined } from '../../helpers/assertion-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { useAiStore } from '../../../stores/ai-store'
import { FIRE_AND_FORGET_DELAY_MS } from './store.fixtures'
import {
  mockCancelAiStream,
  requireTab,
  requireActiveStreamId,
  cleanUpAiStoreTest,
  setUpAiStoreTest,
} from './test-helpers'

beforeEach(() => {
  setUpAiStoreTest()
})
afterEach(() => {
  cleanUpAiStoreTest()
})

describe('useAiStore', () => {
  describe('cancelStream', () => {
    it('stops generating, cancels the active stream over IPC and runs the unlisten function', async () => {
      const unlisten = vi.fn()
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)

      useAiStore.getState().cancelStream(TEST_TAB_ID)

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
      await vi.waitFor(() => {
        expect(mockCancelAiStream).toHaveBeenCalledExactlyOnceWith(streamId)
      })
    })

    it('clears previousResponseId when cancelling an in-flight stream', () => {
      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Response',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_keep',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Follow up',
        settings: {},
      })
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
    })

    it('does nothing when no active stream exists', async () => {
      useAiStore.getState().openPanel(TEST_TAB_ID)
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, FIRE_AND_FORGET_DELAY_MS))
      expect(mockCancelAiStream).not.toHaveBeenCalled()
    })

    it('handles cancelAiStream IPC failure gracefully', async () => {
      mockCancelAiStream.mockRejectedValueOnce(new Error('Cancel failed'))

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Hello',
        settings: {},
      })
      useAiStore.getState().cancelStream(TEST_TAB_ID)

      await new Promise((resolve) => setTimeout(resolve, FIRE_AND_FORGET_DELAY_MS))

      expect(requireTab(TEST_TAB_ID).isGenerating).toBe(false)
    })
  })

  describe('onStreamChunk', () => {
    it('creates a new assistant message when no assistant message exists', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'Hello', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = requireDefined(
        tab.messages.find((message) => message.role === 'assistant'),
        'assistantMsg'
      )
      expect(assistantMsg.content).toBe('Hello')
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })

    it('appends to existing assistant message', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'Hello', kind: 'content' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: ' world', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMessages = tab.messages.filter((message) => message.role === 'assistant')
      expect(assistantMessages).toEqual([
        {
          id: expect.any(String),
          role: 'assistant',
          content: 'Hello world',
          timestamp: expect.any(Number),
        },
      ])
    })

    it('ignores chunks with a stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, 'stale-stream-id', {
        content: 'Should be ignored',
        kind: 'content',
      })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = tab.messages.find((message) => message.role === 'assistant')
      expect(assistantMsg).toBeUndefined()
    })

    it('appends thinking chunks to thinkingContent without affecting content', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'think1', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'think2', kind: 'thinking' })
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'visible', kind: 'content' })
      const tab = requireTab(TEST_TAB_ID)
      const assistantMsg = requireDefined(
        tab.messages.find((message) => message.role === 'assistant'),
        'assistantMsg'
      )
      expect(assistantMsg.thinkingContent).toBe('think1think2')
      expect(assistantMsg.content).toBe('visible')
    })
  })

  describe('onStreamDone', () => {
    it('stops generating and runs the unlisten function when the stream is done', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamDone(TEST_TAB_ID, streamId, { transport: 'chat_completions' })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
    })

    it('does not store previousResponseId for a responses completion without assistant output', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, streamId, {
        responseId: 'resp_empty',
        transport: 'responses',
      })

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
      expect(requireTab(TEST_TAB_ID).lastCompletedSystemPrompt).toBe('')
      expect(requireTab(TEST_TAB_ID).lastCompletedEndpoint).toBe('')
      expect(requireTab(TEST_TAB_ID).lastCompletedModel).toBe('')
    })

    it('clears previousResponseId after a non-responses completion', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const firstStreamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, firstStreamId, { content: 'Answer', kind: 'content' })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, firstStreamId, {
        responseId: 'resp_999',
        transport: 'responses',
      })
      expect(requireTab(TEST_TAB_ID).previousResponseId).toBe('resp_999')

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Second turn',
        settings: {},
      })
      const secondStreamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, secondStreamId, {
        transport: 'chat_completions',
      })

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
      expect(requireTab(TEST_TAB_ID).lastCompletedTransport).toBe('chat_completions')
    })

    it('ignores done event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamDone(TEST_TAB_ID, 'stale-stream-id', {
        transport: 'chat_completions',
      })

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
    })
  })

  describe('onStreamError', () => {
    it('stops generating, records the error and runs the unlisten function on stream error', () => {
      const unlisten = vi.fn()
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().setUnlisten(TEST_TAB_ID, unlisten)
      useAiStore
        .getState()
        .onStreamChunk(TEST_TAB_ID, streamId, { content: 'chunk', kind: 'content' })

      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Connection failed')

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(false)
      expect(tab.error).toBe('Connection failed')
      expect(tab.activeStreamId).toBeNull()
      expect(unlisten).toHaveBeenCalledExactlyOnceWith()
      expect(tab._unlisten).toBeNull()
    })

    it('clears previousResponseId on stream error', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      useAiStore.getState().onStreamChunk(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        content: 'Answer',
        kind: 'content',
      })
      useAiStore.getState().onStreamDone(TEST_TAB_ID, requireActiveStreamId(TEST_TAB_ID), {
        responseId: 'resp_previous',
        transport: 'responses',
      })

      useAiStore.getState().sendMessage(TEST_TAB_ID, {
        connectionId: TEST_CONNECTION_ID,
        message: 'Second turn',
        settings: {},
      })
      const streamId = requireActiveStreamId(TEST_TAB_ID)
      useAiStore.getState().onStreamError(TEST_TAB_ID, streamId, 'Connection failed')

      expect(requireTab(TEST_TAB_ID).previousResponseId).toBeNull()
    })

    it('ignores error event with stale streamId', () => {
      useAiStore
        .getState()
        .sendMessage(TEST_TAB_ID, { connectionId: TEST_CONNECTION_ID, message: 'Hi', settings: {} })
      const streamId = requireActiveStreamId(TEST_TAB_ID)

      useAiStore.getState().onStreamError(TEST_TAB_ID, 'stale-stream-id', 'Should be ignored')

      const tab = requireTab(TEST_TAB_ID)
      expect(tab.isGenerating).toBe(true)
      expect(tab.activeStreamId).toBe(streamId)
      expect(tab.error).toBeNull()
    })
  })
})
