import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ipc } from '../../../ipc-mock'
import { AiMemoriesSettings } from '../../../../components/settings/AiMemoriesSettings'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  BIG_GROUP,
  CONNECTION_MEMORY,
  GROUP_MEMORY,
  SIX_GROUP_MEMORIES,
  WORK_DBS_GROUP,
} from './AiMemoriesSettings.fixtures'
import { buildConnection, settle, setupDefaultMemoryMocks, setupStore } from './test-helpers'

beforeEach(() => {
  setupDefaultMemoryMocks()
})

afterEach(async () => {
  await settle()
})

describe('AiMemoriesSettings sections', () => {
  it('renders the Global section with its memory', async () => {
    setupStore()
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-section-global')).toBeInTheDocument()
    })
    expect(screen.getByText('Always prefer CTEs over subqueries')).toBeInTheDocument()
    expect(screen.getByText(/Saved/)).toBeInTheDocument()
  })

  it('renders per-group sections with nested connection sub-sections', async () => {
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
    expect(screen.getByText('Work DBs')).toBeInTheDocument()
    expect(screen.getByText('prod-db')).toBeInTheDocument()
  })

  it('renders ungrouped connections under "No group" with their memories', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    ipc.override('list_connection_memories', () => [CONNECTION_MEMORY])
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-ungrouped-label')).toBeInTheDocument()
    })
    expect(screen.getByText('local-dev')).toBeInTheDocument()
    expect(screen.getByText('Users table has soft deletes')).toBeInTheDocument()
  })

  it('shows empty state per section when it has no memories', async () => {
    setupStore({ connections: [buildConnection({ id: TEST_CONNECTION_ID, name: 'local-dev' })] })
    render(<AiMemoriesSettings />)
    await waitFor(() => {
      expect(screen.getByTestId('ai-memory-empty-connection-conn-1')).toBeInTheDocument()
    })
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

  it('collapses a group section with more than five memories by default', async () => {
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
    expect(screen.queryByTestId('ai-memory-item-1')).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('ai-memory-item-1')).toBeInTheDocument()
  })
})
