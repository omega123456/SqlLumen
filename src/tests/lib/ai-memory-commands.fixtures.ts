import type { AiMemory } from '../../lib/ai-memory-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

export function makeMemory(overrides: Partial<AiMemory> = {}): AiMemory {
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

export const GLOBAL_MEMORY = makeMemory({
  id: 10,
  scope: 'global',
  connectionId: null,
  content: 'global note',
})

export const GROUP_MEMORY = makeMemory({
  id: 20,
  scope: 'group',
  connectionId: null,
  groupId: 'grp-1',
  content: 'group note',
})

export const CONNECTION_MEMORY = makeMemory({
  id: 30,
  content: 'connection note',
})

export const SEARCH_RESULT_MEMORY = makeMemory({
  id: 2,
  content: 'search result',
})

export function makeMovedMemory(toScope?: AiMemory['scope']): AiMemory {
  return makeMemory({
    id: 99,
    scope: toScope ?? 'global',
    connectionId: null,
    content: 'moved',
  })
}

export const DELETE_GROUP_MEMORY_REQUEST = { scope: 'group' as const, memoryId: 42 }

export const MOVE_CONNECTION_TO_GLOBAL_REQUEST = {
  memoryId: 5,
  fromScope: 'connection' as const,
  toScope: 'global' as const,
  fromConnectionId: TEST_CONNECTION_ID,
}

export const MOVE_GLOBAL_TO_GROUP_REQUEST = {
  memoryId: 7,
  fromScope: 'global' as const,
  toScope: 'group' as const,
  toGroupId: 'grp-2',
}

export const SEARCH_MEMORIES_REQUEST = {
  sessionId: 'session-1',
  query: 'test',
  limit: 5,
}
