import { act } from '@testing-library/react'
import { vi } from 'vitest'
import { ipc } from '../../../ipc-mock'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useToastStore } from '../../../../stores/toast-store'
import type { SavedConnection, ConnectionGroup } from '../../../../types/connection'
import type { AiMemory } from '../../../../lib/ai-memory-commands'
import { makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import { GLOBAL_MEMORY } from './AiMemoriesSettings.fixtures'

export const MEMORY_DRAG_MIME_TYPE = 'application/x-sqllumen-ai-memory'

export async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

export function buildConnection(overrides: Partial<SavedConnection>): SavedConnection {
  return makeSavedConnection({
    id: 'conn',
    name: 'Conn',
    host: 'localhost',
    hasPassword: false,
    color: null,
    ...overrides,
  })
}

export function setupStore(opts?: {
  connections?: SavedConnection[]
  groups?: ConnectionGroup[]
  activeSessions?: Record<string, { profileId: string; groupId: string | null }>
}): void {
  const connections = opts?.connections ?? [
    buildConnection({ id: TEST_CONNECTION_ID, name: 'Sample MySQL' }),
  ]
  const groups = opts?.groups ?? []
  const activeConnections = Object.fromEntries(
    Object.entries(opts?.activeSessions ?? {}).map(([sessionId, info]) => [
      sessionId,
      {
        id: sessionId,
        profile: buildConnection({ id: info.profileId, groupId: info.groupId }),
        status: 'connected' as const,
        serverVersion: '8.0',
      },
    ])
  )
  act(() => {
    useConnectionStore.setState({
      savedConnections: connections,
      connectionGroups: groups,
      activeConnections: activeConnections,
    })
  })
}

export function setupDefaultMemoryMocks(): void {
  vi.clearAllMocks()
  act(() => {
    useToastStore.setState({ toasts: [] })
  })
  ipc.override('list_global_memories', () => [GLOBAL_MEMORY])
  ipc.override('list_group_memories', () => [])
  ipc.override('list_connection_memories', () => [])
}

export interface MockDataTransfer {
  effectAllowed?: string
  dropEffect: string
  types?: string[]
  setData?: ReturnType<typeof vi.fn>
  getData: ReturnType<typeof vi.fn>
}

export function createDragDataTransfer(initialId?: string): MockDataTransfer {
  return {
    effectAllowed: '',
    dropEffect: '',
    setData: vi.fn(),
    getData: initialId === undefined ? vi.fn() : vi.fn(() => initialId),
  }
}

export function createSerializedDataTransfer(
  payload: Record<string, unknown>,
  includeTypes = false
): MockDataTransfer {
  const serialized = JSON.stringify(payload)
  const getData = vi.fn((type?: string) => (type === MEMORY_DRAG_MIME_TYPE ? serialized : ''))
  if (includeTypes) {
    return { dropEffect: '', types: [MEMORY_DRAG_MIME_TYPE], getData: getData }
  }
  return { dropEffect: '', getData: getData }
}

export function dispatchDragEvent(
  element: Element,
  eventName: 'dragstart' | 'dragover' | 'drop',
  dataTransfer: MockDataTransfer
): Event {
  const isCancelable = eventName !== 'dragstart'
  const event = Object.assign(new Event(eventName, { bubbles: true, cancelable: isCancelable }), {
    dataTransfer: dataTransfer,
  })
  act(() => {
    element.dispatchEvent(event)
  })
  return event
}

export function recordMoveMemoryCalls(response: AiMemory): Array<Record<string, unknown>> {
  const moved: Array<Record<string, unknown>> = []
  ipc.overridePayload('move_memory', (args) => {
    moved.push(args)
    return response
  })
  return moved
}
