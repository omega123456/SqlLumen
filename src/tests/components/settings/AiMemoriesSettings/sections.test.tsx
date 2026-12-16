import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast, ipc } from '../../../ipc-mock'
import { resetSettingsStore } from '../../../helpers/settings-test-utils'
import { useSettingsStore } from '../../../../stores/settings-store'
import { AiMemoriesSettings } from '../../../../components/settings/AiMemoriesSettings'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  BIG_GROUP,
  CONNECTION_MEMORY,
  EDITOR_DRAFT,
  EDITOR_WRITE,
  SCOPE_KEY,
  SCOPE_WRITE,
  GROUP_MEMORY,
  SIX_GROUP_MEMORIES,
  WORK_DBS_GROUP,
} from './AiMemoriesSettings.fixtures'
import { buildConnection, settle, setupDefaultMemoryMocks, setupStore } from './test-helpers'

beforeEach(() => {
  resetSettingsStore()
  setupDefaultMemoryMocks()
})

afterEach(async () => {
  await settle()
})

describe('AiMemoriesSettings sections', () => {
  it('persists scope alone and prevents a later Save from restoring a stale scope', async () => {
    const user = userEvent.setup()
    setupStore()
    const store = useSettingsStore.getState()
    store.setPendingChange(EDITOR_WRITE.key, EDITOR_WRITE.value)
    store.setPendingChange(SCOPE_KEY, 'group')
    render(<AiMemoriesSettings />)
    const scope = await screen.findByRole('combobox', { name: 'Default scope for /remember' })
    expect(scope).toHaveTextContent('Connection')
    await user.click(scope)
    await user.click(await screen.findByRole('option', { name: 'Global' }))
    await waitFor(() => expect(scope).toHaveTextContent('Global'))
    expect(ipc.payloads('set_setting')).toEqual([SCOPE_WRITE])
    expect(useSettingsStore.getState().pendingChanges).toEqual(EDITOR_DRAFT)
    expect(useSettingsStore.getState().isDirty).toBe(true)
    await act(() => store.save())
    expect(ipc.payloads('set_setting')).toEqual([SCOPE_WRITE, EDITOR_WRITE])
    expect(store.getSetting(SCOPE_KEY)).toBe(SCOPE_WRITE.value)
  })

  it('keeps the saved scope when an immediate write fails', async () => {
    const user = userEvent.setup()
    setupStore()
    ipc.override('set_setting', () => {
      throw new Error('write failed')
    })
    render(<AiMemoriesSettings />)
    const scope = await screen.findByRole('combobox')
    await user.click(scope)
    await user.click(await screen.findByRole('option', { name: 'Always ask' }))
    await waitFor(() => expectToast('error', 'write failed'))
    expect(scope).toHaveTextContent('Connection')
    expect(scope).toBeEnabled()
    expect(useSettingsStore.getState().isDirty).toBe(false)
  })

  it('renders the Global section with its memory', async () => {
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    expect(screen.getByText('Always prefer CTEs over subqueries')).toBeInTheDocument()
    expect(within(screen.getByTestId('ai-memory-item-1')).getByText(/^Saved /)).toBeInTheDocument()
  })

  it('identifies a grouped connection without nesting it in the group disclosure', async () => {
    setupStore({
      groups: [WORK_DBS_GROUP],
      connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'prod-db', groupId: 'grp-1' })],
    })
    ipc.override('list_group_memories', () => [GROUP_MEMORY])
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-group-grp-1')).toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-memory-section-connection-conn-1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /prod-db Work DBs/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    )
    expect(screen.getByText('prod-db')).toBeInTheDocument()
  })

  it('renders ungrouped connections under "No group" with structured memory metadata', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
    render(<AiMemoriesSettings />)
    const user = userEvent.setup()
    const toggle = await screen.findByRole('button', { name: /local-dev No group/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    const connectionSection = screen.getByTestId('ai-memory-section-connection-conn-1')
    expect(screen.getByText('local-dev')).toBeInTheDocument()
    expect(within(connectionSection).getByText('Users table has soft deletes')).toBeInTheDocument()
    expect(
      within(connectionSection).getByText('Filter WHERE deleted_at IS NULL on users')
    ).toBeInTheDocument()
    expect(within(connectionSection).getByTestId('ai-memory-type-1')).toHaveTextContent('Schema')
    expect(within(connectionSection).getByTestId('ai-memory-source-1')).toHaveTextContent(
      'Assistant'
    )
    expect(
      within(within(connectionSection).getByTestId('ai-memory-item-1')).getByText(/^Updated /)
    ).toBeInTheDocument()
  })

  it('shows empty state per section when it has no memories', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /local-dev No group/ }))
    expect(screen.getByTestId('ai-memory-empty-connection-conn-1')).toBeInTheDocument()
    expect(screen.getByTestId('ai-memory-add-trigger-connection-conn-1')).toBeInTheDocument()
  })

  it('continues rendering when a list command fails', async () => {
    ipc.override('list_global_memories', () => {
      throw new Error('list failed')
    })
    ipc.override('list_connection_memories', () => {
      throw new Error('list failed')
    })
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-memory-empty-global')).toBeInTheDocument()
  })

  it('shows the count of a collapsed group and expands its memories', async () => {
    setupStore({
      groups: [BIG_GROUP],
      connections: [],
    })
    ipc.override('list_group_memories', () => SIX_GROUP_MEMORIES)
    ipc.override('list_global_memories', () => [])
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-toggle-group-grp-1')).toBeInTheDocument()
    })
    const toggle = screen.getByTestId('ai-memory-section-toggle-group-grp-1')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('6 memories')
    expect(screen.queryByTestId('ai-memory-item-1')).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
  })
})
