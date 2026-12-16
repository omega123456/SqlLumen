import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import type { AiMemory } from '../../lib/ai-memory-commands'
import {
  isMemoryScope,
  saveMemory,
  updateMemory,
  listGlobalMemories,
  listGroupMemories,
  listConnectionMemories,
  deleteMemory,
  moveMemory,
  searchMemories,
  reembedAllMemories,
} from '../../lib/ai-memory-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'
import {
  CONNECTION_MEMORY,
  DELETE_GROUP_MEMORY_REQUEST,
  GLOBAL_MEMORY,
  GROUP_MEMORY,
  MOVE_CONNECTION_TO_GLOBAL_REQUEST,
  MOVE_GLOBAL_TO_GROUP_REQUEST,
  SEARCH_MEMORIES_REQUEST,
  SEARCH_RESULT_MEMORY,
  makeMemory,
  makeMovedMemory,
} from './ai-memory-commands.fixtures'

beforeEach(() => {
  ipc.overridePayload<{ scope?: AiMemory['scope']; content?: string }>('save_memory', (args) =>
    makeMemory({
      scope: args?.scope ?? 'connection',
      content: args?.content ?? '',
    })
  )
  ipc.overridePayload<{ memoryId?: number; summary?: string; content?: string }>(
    'update_memory',
    (args) =>
      makeMemory({
        id: args?.memoryId ?? 1,
        summary: args?.summary ?? 'updated',
        content: args?.content ?? 'updated details',
      })
  )
  ipc.override('list_global_memories', () => [GLOBAL_MEMORY])
  ipc.override('list_group_memories', () => [GROUP_MEMORY])
  ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
  ipc.override('delete_memory', () => undefined)
  ipc.overridePayload<{ toScope?: AiMemory['scope'] }>('move_memory', (args) =>
    makeMovedMemory(args?.toScope)
  )
  ipc.override('search_memories', () => [SEARCH_RESULT_MEMORY])
  ipc.override('reembed_all_memories', () => undefined)
})

describe('ai-memory-commands', () => {
  describe('saveMemory', () => {
    it('invokes save_memory with sessionId, content and scope', async () => {
      const result = await saveMemory({
        sessionId: 'session-1',
        content: 'hello world',
        scope: 'global',
      })
      expect(ipc.payloads('save_memory')).toEqual([
        { sessionId: 'session-1', content: 'hello world', scope: 'global' },
      ])
      expect(result.scope).toBe('global')
      expect(result.source).toBe('manual')
    })
  })

  describe('updateMemory', () => {
    it('invokes update_memory with memoryId and updated fields', async () => {
      const TARGET_MEMORY_ID = 5
      const request = {
        memoryId: TARGET_MEMORY_ID,
        memoryType: 'gotcha' as const,
        summary: 'Timezone trap',
        content: 'Events use Europe/London',
      }
      const result = await updateMemory(request)
      expect(ipc.payloads('update_memory')).toEqual([request])
      expect(result.id).toBe(TARGET_MEMORY_ID)
      expect(result.summary).toBe('Timezone trap')
    })
  })

  describe('listGlobalMemories', () => {
    it('invokes list_global_memories with no args', async () => {
      const result = await listGlobalMemories()
      expect(ipc.calls('list_global_memories')).toEqual([{}])
      expect(result).toEqual([GLOBAL_MEMORY])
    })
  })

  describe('listGroupMemories', () => {
    it('invokes list_group_memories with groupId', async () => {
      const result = await listGroupMemories({ groupId: 'grp-1' })
      expect(ipc.calls('list_group_memories')).toEqual([{ groupId: 'grp-1' }])
      expect(result[0].scope).toBe('group')
      expect(result[0].groupId).toBe('grp-1')
    })
  })

  describe('listConnectionMemories', () => {
    it('invokes list_connection_memories with connectionId', async () => {
      const result = await listConnectionMemories({ connectionId: TEST_CONNECTION_ID })
      expect(ipc.calls('list_connection_memories')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
      expect(result[0].scope).toBe('connection')
      expect(result[0].content).toBe('connection note')
    })
  })

  describe('deleteMemory', () => {
    it('invokes delete_memory with scope and memoryId', async () => {
      await deleteMemory(DELETE_GROUP_MEMORY_REQUEST)
      expect(ipc.payloads('delete_memory')).toEqual([DELETE_GROUP_MEMORY_REQUEST])
    })
  })

  describe('moveMemory', () => {
    it('invokes move_memory with scope and owner args', async () => {
      const result = await moveMemory(MOVE_CONNECTION_TO_GLOBAL_REQUEST)
      expect(ipc.payloads('move_memory')).toEqual([MOVE_CONNECTION_TO_GLOBAL_REQUEST])
      expect(result.scope).toBe('global')
    })

    it('passes through group/connection target args', async () => {
      await moveMemory(MOVE_GLOBAL_TO_GROUP_REQUEST)
      expect(ipc.payloads('move_memory')).toEqual([MOVE_GLOBAL_TO_GROUP_REQUEST])
    })
  })

  describe('searchMemories', () => {
    it('invokes search_memories with correct args and returns results', async () => {
      const result = await searchMemories(SEARCH_MEMORIES_REQUEST)
      expect(ipc.payloads('search_memories')).toEqual([SEARCH_MEMORIES_REQUEST])
      expect(result).toEqual([SEARCH_RESULT_MEMORY])
    })
  })

  describe('reembedAllMemories', () => {
    it('invokes reembed_all_memories with no args', async () => {
      await reembedAllMemories()
      expect(ipc.calls('reembed_all_memories')).toEqual([{}])
    })
  })
})

describe('isMemoryScope', () => {
  it('accepts the three memory scopes', () => {
    expect(isMemoryScope('connection')).toBe(true)
    expect(isMemoryScope('group')).toBe(true)
    expect(isMemoryScope('global')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isMemoryScope('ask')).toBe(false)
    expect(isMemoryScope(undefined)).toBe(false)
  })
})
