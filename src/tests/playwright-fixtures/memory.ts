import type {
  AiMemory,
  MoveMemoryRequest,
  SaveMemoryRequest,
  UpdateMemoryRequest,
} from '../../lib/ai-memory-commands'
import { PLAYWRIGHT_MOCK_CONNECTION_ID } from './connections'

const FIXTURE_TS = Math.floor(new Date('2025-01-01T00:00:00.000Z').getTime() / 1000)

export const DEFAULT_GLOBAL_MEMORIES: AiMemory[] = [
  {
    id: 1,
    scope: 'global',
    connectionId: null,
    groupId: null,
    memoryType: 'preference',
    summary: 'Always prefer CTEs over subqueries',
    content: 'Always prefer CTEs over subqueries',
    createdAt: FIXTURE_TS,
    updatedAt: FIXTURE_TS,
    source: 'manual',
  },
]

export const DEFAULT_GROUP_MEMORIES: AiMemory[] = []

export const DEFAULT_CONNECTION_MEMORIES: AiMemory[] = []

interface MemoryOverrideStore {
  global?: AiMemory[]
  group?: Record<string, AiMemory[]>
  connection?: Record<string, AiMemory[]>
}

function getOverrideStore(): MemoryOverrideStore | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as Record<string, unknown>).__mockMemoriesData__ as
    MemoryOverrideStore | undefined
}

export function getGlobalMemoriesFixture(): AiMemory[] {
  return getOverrideStore()?.global ?? DEFAULT_GLOBAL_MEMORIES
}

export function getGroupMemoriesFixture(groupId: string | null | undefined): AiMemory[] {
  const key = String(groupId ?? '')
  return getOverrideStore()?.group?.[key] ?? DEFAULT_GROUP_MEMORIES
}

export function getConnectionMemoriesFixture(connectionId: string | null | undefined): AiMemory[] {
  const key = String(connectionId ?? '')
  return getOverrideStore()?.connection?.[key] ?? DEFAULT_CONNECTION_MEMORIES
}

interface ScopedOwnerInput {
  scope?: AiMemory['scope']
  connectionId?: string | null
  groupId?: string | null
}

function resolveFixtureOwners(
  input: ScopedOwnerInput,
  fallbackGroupId: string | null
): Pick<AiMemory, 'scope' | 'connectionId' | 'groupId'> {
  const scope = input.scope ?? 'connection'
  if (scope === 'connection') {
    return {
      scope: scope,
      connectionId: input.connectionId ?? PLAYWRIGHT_MOCK_CONNECTION_ID,
      groupId: null,
    }
  }
  if (scope === 'group') {
    return {
      scope: scope,
      connectionId: null,
      groupId: input.groupId ?? fallbackGroupId,
    }
  }
  return { scope: scope, connectionId: null, groupId: null }
}

export function getSavedMemoryFixture(args: Partial<SaveMemoryRequest> | undefined): AiMemory {
  const input = args ?? {}
  const owners = resolveFixtureOwners(input, 'grp-playwright-1')
  const content = String(input.content ?? '')
  const now = Math.floor(Date.now() / 1000)
  return {
    id: 1,
    ...owners,
    memoryType: input.memoryType ?? 'domain',
    summary: input.summary ?? content,
    content: content,
    createdAt: now,
    updatedAt: now,
    source: 'manual',
  }
}

export function getUpdatedMemoryFixture(args: Partial<UpdateMemoryRequest> | undefined): AiMemory {
  const input = args ?? {}
  const owners = resolveFixtureOwners(input, null)
  const content = String(input.content ?? '')
  const now = Math.floor(Date.now() / 1000)
  return {
    id: input.memoryId ?? 1,
    ...owners,
    memoryType: input.memoryType ?? 'domain',
    summary: input.summary ?? content,
    content: content,
    createdAt: FIXTURE_TS,
    updatedAt: now,
    source: 'manual',
  }
}

function nonEmptyIdOrNull(id: unknown): string | null {
  return String(id ?? '') || null
}

export function getMovedMemoryFixture(args: Partial<MoveMemoryRequest> | undefined): AiMemory {
  const scope = args?.toScope ?? 'connection'
  const now = Math.floor(Date.now() / 1000)
  return {
    id: args?.memoryId ?? 99,
    scope: scope,
    connectionId: scope === 'connection' ? nonEmptyIdOrNull(args?.toConnectionId) : null,
    groupId: scope === 'group' ? nonEmptyIdOrNull(args?.toGroupId) : null,
    memoryType: 'domain',
    summary: 'moved memory',
    content: 'moved memory',
    createdAt: now,
    updatedAt: now,
    source: 'manual',
  }
}
