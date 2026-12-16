import type { AiMemory } from '../../../../lib/ai-memory-commands'
import type { ConnectionGroup } from '../../../../types/connection'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

export const SCOPE_KEY = 'ai.rememberScope'
export const SCOPE_WRITE = { key: SCOPE_KEY, value: 'global' }
export const EDITOR_WRITE = { key: 'editor.fontSize', value: '16' }
export const EDITOR_DRAFT = { [EDITOR_WRITE.key]: EDITOR_WRITE.value }
export const MOVE_TO_WORK = {
  memoryId: 1,
  fromScope: 'global',
  toScope: 'group',
  toGroupId: 'grp-1',
}
export const MOVE_DESTINATIONS = ['Group: Work', 'Connection: Sample MySQL (No group)']

export const GLOBAL_MEMORY: AiMemory = {
  id: 1,
  scope: 'global',
  connectionId: null,
  groupId: null,
  memoryType: 'preference',
  summary: 'Always prefer CTEs over subqueries',
  content: 'Always prefer CTEs over subqueries',
  createdAt: 1745107200,
  updatedAt: 1745107200,
  source: 'manual',
}

export const GROUP_MEMORY: AiMemory = {
  id: 1,
  scope: 'group',
  connectionId: null,
  groupId: 'grp-1',
  memoryType: 'gotcha',
  summary: 'All timestamps are UTC',
  content: 'All timestamps are UTC',
  createdAt: 1745107200,
  updatedAt: 1745107200,
  source: 'manual',
}

export const CONNECTION_MEMORY: AiMemory = {
  id: 1,
  scope: 'connection',
  connectionId: TEST_CONNECTION_ID,
  groupId: null,
  memoryType: 'schema',
  summary: 'Users table has soft deletes',
  content: 'Filter WHERE deleted_at IS NULL on users',
  createdAt: 1745107200,
  updatedAt: 1745110800,
  source: 'assistant',
}

export const WORK_DBS_GROUP: ConnectionGroup = {
  id: 'grp-1',
  name: 'Work DBs',
  parentId: null,
  sortOrder: 0,
  createdAt: '',
  color: null,
}

export const WORK_GROUP: ConnectionGroup = {
  id: 'grp-1',
  name: 'Work',
  parentId: null,
  sortOrder: 0,
  createdAt: '',
  color: null,
}

export const BIG_GROUP: ConnectionGroup = {
  id: 'grp-1',
  name: 'Big Group',
  parentId: null,
  sortOrder: 0,
  createdAt: '',
  color: null,
}

export const SIX_GROUP_MEMORIES: AiMemory[] = Array.from({ length: 6 }, (_, memoryIndex) => ({
  id: memoryIndex + 1,
  scope: 'group',
  connectionId: null,
  groupId: 'grp-1',
  memoryType: 'domain',
  summary: `note ${memoryIndex}`,
  content: `note ${memoryIndex}`,
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}))

export const SAVED_GLOBAL_MEMORY: AiMemory = {
  id: 2,
  scope: 'global',
  connectionId: null,
  groupId: null,
  memoryType: 'domain',
  summary: 'new note',
  content: 'new note',
  createdAt: 1745107200,
  updatedAt: 1745107200,
  source: 'manual',
}

export const SAVED_NO_SESSION_MEMORY: AiMemory = {
  id: 2,
  scope: 'global',
  connectionId: null,
  groupId: null,
  memoryType: 'domain',
  summary: 'x',
  content: 'x',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const SAVED_CONNECTION_MEMORY: AiMemory = {
  id: 5,
  scope: 'connection',
  connectionId: TEST_CONNECTION_ID,
  groupId: null,
  memoryType: 'domain',
  summary: 'note',
  content: 'note',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const SAVED_UNGROUPED_MEMORY: AiMemory = {
  id: 7,
  scope: 'connection',
  connectionId: TEST_CONNECTION_ID,
  groupId: null,
  memoryType: 'domain',
  summary: 'x',
  content: 'x',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const MOVED_TO_CONNECTION_MEMORY: AiMemory = {
  id: 99,
  scope: 'connection',
  connectionId: TEST_CONNECTION_ID,
  groupId: null,
  memoryType: 'domain',
  summary: 'moved',
  content: 'moved',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const MOVED_TO_SECOND_CONNECTION_MEMORY: AiMemory = {
  id: 99,
  scope: 'connection',
  connectionId: 'conn-2',
  groupId: null,
  memoryType: 'domain',
  summary: 'moved',
  content: 'moved',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const MOVED_TO_GLOBAL_MEMORY: AiMemory = {
  id: 99,
  scope: 'global',
  connectionId: null,
  groupId: null,
  memoryType: 'domain',
  summary: 'moved',
  content: 'moved',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}

export const UNFOUND_MOVE_MEMORY: AiMemory = {
  id: 1,
  scope: 'global',
  connectionId: null,
  groupId: null,
  memoryType: 'domain',
  summary: '',
  content: '',
  createdAt: 1,
  updatedAt: 1,
  source: 'manual',
}
