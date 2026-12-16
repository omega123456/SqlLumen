import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast, ipc } from '../../../ipc-mock'
import { AiMemoriesSettings } from '../../../../components/settings/AiMemoriesSettings'
import { MEMORIES_CHANGED_EVENT } from '../../../../lib/ai-memory-commands'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  GLOBAL_MEMORY,
  GROUP_MEMORY,
  MOVE_DESTINATIONS,
  MOVE_TO_WORK,
  SAVED_CONNECTION_MEMORY,
  SAVED_GLOBAL_MEMORY,
  SAVED_UNGROUPED_MEMORY,
  WORK_GROUP,
} from './AiMemoriesSettings.fixtures'
import { buildConnection, settle, setupDefaultMemoryMocks, setupStore } from './test-helpers'

function findConfirmDeleteButton(): HTMLElement {
  const dialogButtons = screen.getAllByRole('button', { name: 'Delete' })
  return (
    dialogButtons.find((button) => button.closest('[role="dialog"]') !== null) ??
    dialogButtons[dialogButtons.length - 1]
  )
}

beforeEach(() => {
  setupDefaultMemoryMocks()
})

afterEach(async () => {
  await settle()
})

describe('AiMemoriesSettings mutations', () => {
  it('moves by keyboard to another scope without offering the current owner', async () => {
    const user = userEvent.setup()
    setupStore({ groups: [WORK_GROUP] })
    ipc.override('move_memory', () => GROUP_MEMORY)
    render(<AiMemoriesSettings />)
    const move = await screen.findByRole('button', { name: 'Move to…' })
    act(() => move.focus())
    await user.keyboard('{Enter}')
    const options = await screen.findAllByRole('menuitem')
    expect(options.map((option) => option.textContent)).toEqual(MOVE_DESTINATIONS)
    await user.keyboard('{Home}{Enter}')
    await waitFor(() => expect(ipc.payloads('move_memory')).toEqual([MOVE_TO_WORK]))
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('deletes a memory with confirmation and calls delete_memory', async () => {
    const user = userEvent.setup()
    const deleted: Array<Record<string, unknown>> = []
    ipc.overridePayload('delete_memory', (args) => {
      deleted.push(args)
      return undefined
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-delete-1'))
    expect(screen.getByText('Delete memory')).toBeInTheDocument()
    await user.click(findConfirmDeleteButton())

    await waitFor(() => {
      expect(deleted).toEqual([expect.objectContaining({ scope: 'global', memoryId: 1 })])
    })
    await settle()
  })

  it('adds a memory inline at global scope without requiring an active session', async () => {
    const user = userEvent.setup()
    const saved: Array<Record<string, unknown>> = []
    ipc.overridePayload('save_memory', (args) => {
      saved.push(args)
      return SAVED_GLOBAL_MEMORY
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'new note')
    await user.click(screen.getByTestId('ai-memory-add-save-global'))

    await waitFor(() => {
      expect(saved).toEqual([{ scope: 'global', content: 'new note' }])
    })
    await settle()
  })

  it('edits an existing memory via MemoryEditorDialog and handles errors', async () => {
    const UPDATED_AT_EPOCH = 1_745_199_999
    const user = userEvent.setup()
    const updates: Array<Record<string, unknown>> = []
    ipc.overridePayload('update_memory', (args) => {
      updates.push(args)
      return {
        ...GLOBAL_MEMORY,
        memoryType: 'gotcha',
        summary: 'Updated summary',
        content: 'Updated detail body',
        updatedAt: UPDATED_AT_EPOCH,
      }
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-edit-1')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-edit-1'))
    expect(screen.getByTestId('ai-memory-editor-dialog')).toBeInTheDocument()
    const summaryInput = screen.getByTestId('ai-memory-edit-summary')
    const contentInput = screen.getByTestId('ai-memory-edit-content')
    await user.clear(summaryInput)
    await user.type(summaryInput, 'Updated summary')
    await user.clear(contentInput)
    await user.type(contentInput, 'Updated detail body')
    await user.click(screen.getByTestId('ai-memory-edit-type'))
    await user.click(await screen.findByRole('option', { name: /Gotcha/ }))
    await user.click(screen.getByTestId('ai-memory-edit-save'))

    await waitFor(() => {
      expect(updates).toEqual([
        {
          memoryId: 1,
          memoryType: 'gotcha',
          summary: 'Updated summary',
          content: 'Updated detail body',
        },
      ])
    })
    expect(screen.queryByTestId('ai-memory-editor-dialog')).not.toBeInTheDocument()

    ipc.override('update_memory', () => {
      throw new Error('update failed')
    })
    await user.click(screen.getByTestId('ai-memory-edit-1'))
    await user.click(screen.getByTestId('ai-memory-edit-save'))
    await waitFor(() => expectToast('error', 'Failed to update memory'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('ai-memory-editor-dialog')).not.toBeInTheDocument()
  })

  it('reloads memories live when ai-memories-changed event is emitted', async () => {
    let calls = 0
    ipc.override('list_global_memories', () => {
      calls += 1
      return calls === 1 ? [GLOBAL_MEMORY] : [GLOBAL_MEMORY, SAVED_GLOBAL_MEMORY]
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })
    act(() => {
      ipc.emit(MEMORIES_CHANGED_EVENT, undefined)
    })
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-2')).toBeInTheDocument()
    })
  })

  it('cancels the inline add form and clears the draft', async () => {
    const user = userEvent.setup()
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'draft text')
    await user.click(screen.getByTestId('ai-memory-add-cancel-global'))
    await waitFor(() => {
      expect(screen.queryByTestId('ai-memory-add-textarea-global')).not.toBeInTheDocument()
    })
  })

  it('adds a memory at connection and group scope with direct owner ids', async () => {
    const user = userEvent.setup()
    const saved: Array<Record<string, unknown>> = []
    ipc.overridePayload('save_memory', (args) => {
      saved.push(args)
      return SAVED_CONNECTION_MEMORY
    })
    setupStore({
      groups: [WORK_GROUP],
      connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'prod', groupId: 'grp-1' })],
    })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-connection-conn-1')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-section-toggle-connection-conn-1'))
    await user.click(screen.getByTestId('ai-memory-add-trigger-connection-conn-1'))
    const connectionTextarea = await screen.findByTestId('ai-memory-add-textarea-connection-conn-1')
    await user.type(connectionTextarea, 'conn note')
    await user.click(screen.getByTestId('ai-memory-add-save-connection-conn-1'))
    await waitFor(() =>
      expect(saved).toEqual([
        { scope: 'connection', connectionId: TEST_CONNECTION_ID, content: 'conn note' },
      ])
    )

    await user.click(screen.getByTestId('ai-memory-section-toggle-group-grp-1'))
    await user.click(screen.getByTestId('ai-memory-add-trigger-group-grp-1'))
    const groupTextarea = await screen.findByTestId('ai-memory-add-textarea-group-grp-1')
    await user.type(groupTextarea, 'group note')
    await user.click(screen.getByTestId('ai-memory-add-save-group-grp-1'))
    await waitFor(() =>
      expect(saved).toEqual([
        { scope: 'connection', connectionId: TEST_CONNECTION_ID, content: 'conn note' },
        { scope: 'group', groupId: 'grp-1', content: 'group note' },
      ])
    )
    await settle()
  })

  it('surfaces an error when delete fails', async () => {
    const user = userEvent.setup()
    ipc.override('delete_memory', () => {
      throw new Error('nope')
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-memory-delete-1'))
    await user.click(findConfirmDeleteButton())
    await waitFor(() => expectToast('error', 'Failed to delete'))
  })

  it('surfaces an error when inline add save fails', async () => {
    const user = userEvent.setup()
    ipc.override('save_memory', () => {
      throw new Error('save failed')
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'x')
    await user.click(screen.getByTestId('ai-memory-add-save-global'))
    await waitFor(() => expectToast('error', 'Failed to save'))
  })

  it('closes the inline add form when Escape is pressed in the textarea', async () => {
    const user = userEvent.setup()
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'abc{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('ai-memory-add-textarea-global')).not.toBeInTheDocument()
    })
  })

  it('adds to an ungrouped connection and cancels the delete dialog', async () => {
    const user = userEvent.setup()
    const saved: Array<Record<string, unknown>> = []
    ipc.overridePayload('save_memory', (args) => {
      saved.push(args)
      return SAVED_UNGROUPED_MEMORY
    })
    setupStore({
      connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })],
    })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-connection-conn-1')).toBeInTheDocument()
    })
    await user.click(screen.getByTestId('ai-memory-section-toggle-connection-conn-1'))
    await user.click(screen.getByTestId('ai-memory-add-trigger-connection-conn-1'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-connection-conn-1')
    await user.type(textarea, 'ungrouped note')
    await user.click(screen.getByTestId('ai-memory-add-save-connection-conn-1'))
    await waitFor(() =>
      expect(saved).toEqual([
        { scope: 'connection', connectionId: TEST_CONNECTION_ID, content: 'ungrouped note' },
      ])
    )
    await settle()

    await user.click(screen.getByTestId('ai-memory-delete-1'))
    expect(screen.getByText('Delete memory')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByText('Delete memory')).not.toBeInTheDocument()
    })
  })
})
