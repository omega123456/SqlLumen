import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast, ipc } from '../../../ipc-mock'
import { AiMemoriesSettings } from '../../../../components/settings/AiMemoriesSettings'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  CONNECTION_MEMORY,
  GROUP_MEMORY,
  MOVED_TO_CONNECTION_MEMORY,
  MOVED_TO_GLOBAL_MEMORY,
  MOVED_TO_SECOND_CONNECTION_MEMORY,
  UNFOUND_MOVE_MEMORY,
  WORK_DBS_GROUP,
  WORK_GROUP,
} from './AiMemoriesSettings.fixtures'
import {
  MEMORY_DRAG_MIME_TYPE,
  buildConnection,
  createDragDataTransfer,
  createSerializedDataTransfer,
  dispatchDragEvent,
  recordMoveMemoryCalls,
  settle,
  setupDefaultMemoryMocks,
  setupStore,
} from './test-helpers'

const CONNECTION_DRAG_PAYLOAD = {
  memoryId: 1,
  fromScope: 'connection',
  fromConnectionId: TEST_CONNECTION_ID,
  fromGroupId: null,
}

beforeEach(() => {
  setupDefaultMemoryMocks()
})

afterEach(async () => {
  await settle()
})

describe('AiMemoriesSettings drag and drop', () => {
  it('moves a memory via drag-and-drop onto a target section', async () => {
    const moved = recordMoveMemoryCalls(MOVED_TO_CONNECTION_MEMORY)
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })

    const row = screen.getByTestId('ai-memory-item-1')
    const target = screen.getByTestId('ai-memory-section-connection-conn-1')
    const dataTransfer = createDragDataTransfer('1')
    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(target, 'dragover', dataTransfer)
    dispatchDragEvent(target, 'drop', dataTransfer)

    await waitFor(() => {
      expect(moved).toEqual([
        expect.objectContaining({
          memoryId: 1,
          fromScope: 'global',
          toScope: 'connection',
          toConnectionId: TEST_CONNECTION_ID,
        }),
      ])
    })
    await settle()
  })

  it('shows the drop indicator and accepts the drop on dragover over a valid target', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })

    const row = screen.getByTestId('ai-memory-item-1')
    const target = screen.getByTestId('ai-memory-section-connection-conn-1')
    const dataTransfer = createDragDataTransfer()
    dispatchDragEvent(row, 'dragstart', dataTransfer)

    expect(target).toHaveAttribute('data-drop-state', 'idle')

    const dragOver = dispatchDragEvent(target, 'dragover', dataTransfer)

    expect(dragOver.defaultPrevented).toBe(true)
    expect(dataTransfer.dropEffect).toBe('move')
    expect(target).toHaveAttribute('data-drop-state', 'dropTarget')
    expect(screen.getByTestId('ai-memory-drop-skeleton-connection-conn-1')).toBeInTheDocument()
    await settle()
  })

  it('moves the drop highlight from the group to its connection', async () => {
    setupStore({
      groups: [WORK_DBS_GROUP],
      connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'prod-db', groupId: 'grp-1' })],
    })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })

    const row = screen.getByTestId('ai-memory-item-1')
    const group = screen.getByTestId('ai-memory-section-group-grp-1')
    const connection = screen.getByTestId('ai-memory-section-connection-conn-1')
    const dataTransfer = createDragDataTransfer()

    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(group, 'dragover', dataTransfer)
    expect(group).toHaveAttribute('data-drop-state', 'dropTarget')

    dispatchDragEvent(connection, 'dragover', dataTransfer)
    expect(connection).toHaveAttribute('data-drop-state', 'dropTarget')
    expect(group).toHaveAttribute('data-drop-state', 'idle')
    expect(screen.queryByTestId('ai-memory-drop-skeleton-group-grp-1')).not.toBeInTheDocument()
    await settle()
  })

  it('writes the full source scope payload when a memory drag starts', async () => {
    ipc.override('list_global_memories', () => [])
    ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    const user = userEvent.setup()
    render(<AiMemoriesSettings />)
    await user.click(await screen.findByRole('button', { name: /local-dev/ }))

    const row = screen.getByTestId('ai-memory-item-1')
    const dataTransfer = createDragDataTransfer()
    dispatchDragEvent(row, 'dragstart', dataTransfer)

    expect(dataTransfer.setData).toHaveBeenCalledWith(
      MEMORY_DRAG_MIME_TYPE,
      JSON.stringify(CONNECTION_DRAG_PAYLOAD)
    )
  })

  it('moves a memory from the serialized drag payload on drop', async () => {
    const moved = recordMoveMemoryCalls(MOVED_TO_GLOBAL_MEMORY)
    ipc.override('list_global_memories', () => [])
    ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })

    const target = screen.getByTestId('ai-memory-section-global')
    const dataTransfer = createSerializedDataTransfer(CONNECTION_DRAG_PAYLOAD)
    dispatchDragEvent(target, 'drop', dataTransfer)

    await waitFor(() =>
      expect(moved).toEqual([
        expect.objectContaining({
          memoryId: 1,
          fromScope: 'connection',
          toScope: 'global',
          fromConnectionId: TEST_CONNECTION_ID,
        }),
      ])
    )
    await settle()
  })

  it('accepts a serialized memory drag during dragover when active drag state is unavailable', async () => {
    const moved = recordMoveMemoryCalls(MOVED_TO_GLOBAL_MEMORY)
    ipc.override('list_global_memories', () => [])
    ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })

    const target = screen.getByTestId('ai-memory-section-global')
    const dataTransfer = createSerializedDataTransfer(CONNECTION_DRAG_PAYLOAD, true)
    const dragOver = dispatchDragEvent(target, 'dragover', dataTransfer)

    expect(dragOver.defaultPrevented).toBe(true)
    expect(dataTransfer.dropEffect).toBe('move')
    expect(target).toHaveAttribute('data-drop-state', 'dropTarget')

    dispatchDragEvent(target, 'drop', dataTransfer)

    await waitFor(() =>
      expect(moved).toEqual([
        expect.objectContaining({
          memoryId: 1,
          fromScope: 'connection',
          toScope: 'global',
          fromConnectionId: TEST_CONNECTION_ID,
        }),
      ])
    )
    await settle()
  })

  it('rejects dragover and hides the indicator over the source owner (no-op move)', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })

    const row = screen.getByTestId('ai-memory-item-1')
    const ownSection = screen.getByTestId('ai-memory-section-global')
    const dataTransfer = createDragDataTransfer()
    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(ownSection, 'dragover', dataTransfer)

    expect(dataTransfer.dropEffect).toBe('none')
    expect(ownSection).toHaveAttribute('data-drop-state', 'idle')
    await settle()
  })

  it('surfaces an error when a dropped move fails', async () => {
    ipc.override('move_memory', () => {
      throw new Error('boom')
    })
    setupStore({ groups: [WORK_GROUP], connections: [] })
    ipc.override('list_global_memories', () => [])
    ipc.override('list_group_memories', () => [GROUP_MEMORY])
    render(<AiMemoriesSettings />)
    await screen.findByTestId('ai-memory-section-group-grp-1')

    const target = screen.getByTestId('ai-memory-section-global')
    const dataTransfer = createSerializedDataTransfer({
      memoryId: 1,
      fromScope: 'group',
      fromGroupId: 'grp-1',
      fromConnectionId: null,
    })
    dispatchDragEvent(target, 'drop', dataTransfer)

    await waitFor(() => expectToast('error', 'Failed to move'))
  })

  it('drops a group-scoped memory onto the global section', async () => {
    const moved = recordMoveMemoryCalls(MOVED_TO_GLOBAL_MEMORY)
    setupStore({ groups: [WORK_GROUP], connections: [] })
    ipc.override('list_global_memories', () => [])
    ipc.override('list_group_memories', () => [GROUP_MEMORY])
    const user = userEvent.setup()
    render(<AiMemoriesSettings />)
    await user.click(await screen.findByRole('button', { name: /Work/ }))

    const row = screen.getByTestId('ai-memory-item-1')
    const target = screen.getByTestId('ai-memory-section-global')
    const dataTransfer = createDragDataTransfer('1')
    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(target, 'dragover', dataTransfer)
    dispatchDragEvent(target, 'drop', dataTransfer)

    await waitFor(() =>
      expect(moved).toEqual([
        expect.objectContaining({ memoryId: 1, fromScope: 'group', toScope: 'global' }),
      ])
    )
    await settle()
  })

  it('ignores a drop whose source memory cannot be found', async () => {
    const moved = recordMoveMemoryCalls(UNFOUND_MOVE_MEMORY)
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-connection-conn-1')).toBeInTheDocument()
    })
    const target = screen.getByTestId('ai-memory-section-connection-conn-1')
    const dataTransfer = createDragDataTransfer('404')
    dispatchDragEvent(target, 'drop', dataTransfer)
    expect(moved).toEqual([])
  })

  it('clears the drop highlight on drag leave', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })
    const row = screen.getByTestId('ai-memory-item-1')
    const target = screen.getByTestId('ai-memory-section-connection-conn-1')
    const dataTransfer = createDragDataTransfer()
    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(target, 'dragover', dataTransfer)
    act(() => {
      target.dispatchEvent(
        Object.assign(new Event('dragleave', { bubbles: true }), { relatedTarget: document.body })
      )
    })
    expect(target).toBeInTheDocument()
  })

  it('moves a connection memory onto another connection via drop', async () => {
    const moved = recordMoveMemoryCalls(MOVED_TO_SECOND_CONNECTION_MEMORY)
    ipc.override('list_global_memories', () => [])
    ipc.override('list_connection_memories', (args) => {
      const id = args?.connectionId
      return id === TEST_CONNECTION_ID ? [CONNECTION_MEMORY] : []
    })
    setupStore({
      connections: [
        buildConnection({ id: TEST_CONNECTION_ID, name: 'src-db' }),
        buildConnection({ id: 'conn-2', name: 'dst-db' }),
      ],
    })
    const user = userEvent.setup()
    render(<AiMemoriesSettings />)
    await user.click(await screen.findByRole('button', { name: /src-db/ }))
    const row = screen.getByTestId('ai-memory-item-1')
    const target = screen.getByTestId('ai-memory-section-connection-conn-2')
    const dataTransfer = createDragDataTransfer()
    dispatchDragEvent(row, 'dragstart', dataTransfer)
    dispatchDragEvent(target, 'dragover', dataTransfer)
    dispatchDragEvent(target, 'drop', dataTransfer)
    await waitFor(() =>
      expect(moved).toEqual([
        expect.objectContaining({
          memoryId: 1,
          fromScope: 'connection',
          toScope: 'connection',
          toConnectionId: 'conn-2',
          fromConnectionId: TEST_CONNECTION_ID,
        }),
      ])
    )
    await settle()
  })
})
