import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import type { AiMemory } from '../../lib/ai-memory-commands'
import {
  isMemoryScope,
  saveMemory,
  listGlobalMemories,
  listGroupMemories,
  listConnectionMemories,
  deleteMemory,
  moveMemory,
  searchMemories,
  reembedAllMemories,
} from '../../lib/ai-memory-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

function makeMemory(overrides: Partial<AiMemory> = {}): AiMemory {
  return {
    id: 1,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'test memory',
    createdAt: 1700000000,
    source: 'manual',
    ...overrides,
  }
}

beforeEach(() => {
  ipc.overridePayload<{ scope?: AiMemory['scope']; content?: string }>('save_memory', (args) =>
    makeMemory({
      scope: args?.scope ?? 'connection',
      content: args?.content ?? '',
    })
  )
  ipc.override('list_global_memories', () => [
    makeMemory({ id: 10, scope: 'global', connectionId: null, content: 'global note' }),
  ])
  ipc.override('list_group_memories', () => [
    makeMemory({
      id: 20,
      scope: 'group',
      connectionId: null,
      groupId: 'grp-1',
      content: 'group note',
    }),
  ])
  ipc.override('list_connection_memories', () => [
    makeMemory({ id: 30, content: 'connection note' }),
  ])
  ipc.override('delete_memory', () => undefined)
  ipc.overridePayload<{ toScope?: AiMemory['scope'] }>('move_memory', (args) =>
    makeMemory({
      id: 99,
      scope: args?.toScope ?? 'global',
      connectionId: null,
      content: 'moved',
    })
  )
  ipc.override('search_memories', () => [makeMemory({ id: 2, content: 'search result' })])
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

  describe('listGlobalMemories', () => {
    it('invokes list_global_memories with no args', async () => {
      const result = await listGlobalMemories()
      expect(ipc.calls('list_global_memories')).toEqual([{}])
      expect(result).toEqual([
        makeMemory({ id: 10, scope: 'global', connectionId: null, content: 'global note' }),
      ])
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
      await deleteMemory({ scope: 'group', memoryId: 42 })
      expect(ipc.payloads('delete_memory')).toEqual([{ scope: 'group', memoryId: 42 }])
    })
  })

  describe('moveMemory', () => {
    it('invokes move_memory with scope and owner args', async () => {
      const result = await moveMemory({
        memoryId: 5,
        fromScope: 'connection',
        toScope: 'global',
        fromConnectionId: TEST_CONNECTION_ID,
      })
      expect(ipc.payloads('move_memory')).toEqual([
        {
          memoryId: 5,
          fromScope: 'connection',
          toScope: 'global',
          fromConnectionId: TEST_CONNECTION_ID,
        },
      ])
      expect(result.scope).toBe('global')
    })

    it('passes through group/connection target args', async () => {
      await moveMemory({
        memoryId: 7,
        fromScope: 'global',
        toScope: 'group',
        toGroupId: 'grp-2',
      })
      expect(ipc.payloads('move_memory')).toEqual([
        { memoryId: 7, fromScope: 'global', toScope: 'group', toGroupId: 'grp-2' },
      ])
    })
  })

  describe('searchMemories', () => {
    it('invokes search_memories with correct args and returns results', async () => {
      const result = await searchMemories({ sessionId: 'session-1', query: 'test', limit: 5 })
      expect(ipc.payloads('search_memories')).toEqual([
        { sessionId: 'session-1', query: 'test', limit: 5 },
      ])
      expect(result).toEqual([makeMemory({ id: 2, content: 'search result' })])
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
