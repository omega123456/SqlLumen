import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast, ipc } from '../../../ipc-mock'
import { AiMemoriesSettings } from '../../../../components/settings/AiMemoriesSettings'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  GROUP_MEMORY,
  MOVE_DESTINATIONS,
  MOVE_TO_WORK,
  SAVED_CONNECTION_MEMORY,
  SAVED_GLOBAL_MEMORY,
  SAVED_NO_SESSION_MEMORY,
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

  it('adds a memory inline at the section scope using an active session', async () => {
    const user = userEvent.setup()
    const saved: Array<Record<string, unknown>> = []
    ipc.overridePayload('save_memory', (args) => {
      saved.push(args)
      return SAVED_GLOBAL_MEMORY
    })
    setupStore({
      activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: null } },
    })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'new note')
    await user.click(screen.getByTestId('ai-memory-add-save-global'))

    await waitFor(() => {
      expect(saved).toEqual([
        expect.objectContaining({ scope: 'global', content: 'new note', sessionId: 'sess-1' }),
      ])
    })
    await settle()
  })

  it('shows an error when adding with no active session for the scope', async () => {
    const user = userEvent.setup()
    let saveCount = 0
    ipc.override('save_memory', () => {
      saveCount += 1
      return SAVED_NO_SESSION_MEMORY
    })
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-memory-add-trigger-global'))
    const textarea = await screen.findByTestId('ai-memory-add-textarea-global')
    await user.type(textarea, 'note')
    await user.click(screen.getByTestId('ai-memory-add-save-global'))

    await waitFor(() => expectToast('error', 'active connection'))
    expect(saveCount).toBe(0)
  })

  it('cancels the inline add form and clears the draft', async () => {
    const user = userEvent.setup()
    setupStore({
      activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: null } },
    })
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

  it('adds a memory at connection and group scope using a matching session', async () => {
    const user = userEvent.setup()
    const saved: Array<Record<string, unknown>> = []
    ipc.overridePayload('save_memory', (args) => {
      saved.push(args)
      return SAVED_CONNECTION_MEMORY
    })
    setupStore({
      groups: [WORK_GROUP],
      connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'prod', groupId: 'grp-1' })],
      activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: 'grp-1' } },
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
      expect(saved).toEqual([expect.objectContaining({ scope: 'connection', sessionId: 'sess-1' })])
    )

    await user.click(screen.getByTestId('ai-memory-section-toggle-group-grp-1'))
    await user.click(screen.getByTestId('ai-memory-add-trigger-group-grp-1'))
    const groupTextarea = await screen.findByTestId('ai-memory-add-textarea-group-grp-1')
    await user.type(groupTextarea, 'group note')
    await user.click(screen.getByTestId('ai-memory-add-save-group-grp-1'))
    await waitFor(() =>
      expect(saved).toEqual([
        expect.objectContaining({ scope: 'connection', sessionId: 'sess-1' }),
        expect.objectContaining({ scope: 'group', sessionId: 'sess-1' }),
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
    setupStore({ activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: null } } })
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
    setupStore({ activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: null } } })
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
      activeSessions: { 'sess-1': { profileId: TEST_CONNECTION_ID, groupId: null } },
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
      expect(saved).toEqual([expect.objectContaining({ scope: 'connection', sessionId: 'sess-1' })])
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
