import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import {
  BOTH_SELECTIONS,
  CONNECTION_PAGE,
  FIELDS,
  REBUILD_CALLS,
  REINDEX_CONNECTION_STATES,
  REINDEX_PROGRESS,
  SESSIONS,
} from './AiSettings.fixtures'
import { configureChat, renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(() => {
  setupAiSettingsBeforeEach()
  configureChat(BOTH_SELECTIONS)
})

describe('AiSettings — rebuild index', () => {
  it('opens Embeddings for a saved model and rebuilds every registered session only after confirmation', async () => {
    const user = userEvent.setup()
    const forceRebuild = vi.fn().mockResolvedValue(undefined)
    useSchemaIndexStore.setState({
      forceRebuild,
    })
    await renderAiSettings(CONNECTION_PAGE)
    const rebuild = screen.getByTestId(FIELDS.rebuild)
    expect(rebuild).toBeDisabled()
    act(() => {
      useSchemaIndexStore.setState({
        sessionToProfile: SESSIONS,
        connections: REINDEX_CONNECTION_STATES.readyConnection,
      })
    })
    expect(rebuild).toBeEnabled()
    expect(screen.queryByTestId('ai-reindex-status')).not.toBeInTheDocument()
    await user.click(rebuild)
    await user.click(await screen.findByTestId('confirm-cancel-button'))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(forceRebuild).not.toHaveBeenCalled()

    await user.click(rebuild)
    await user.click(await screen.findByTestId('confirm-confirm-button'))
    await waitFor(() => expect(forceRebuild.mock.calls).toEqual(REBUILD_CALLS))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Embeddings/ }))
    expect(screen.queryByTestId(FIELDS.rebuild)).not.toBeInTheDocument()
  })

  it.each(REINDEX_PROGRESS)(
    'prevents duplicate rebuilds during $phase',
    async ({ connections, progress }) => {
      useSchemaIndexStore.setState({ connections: connections, sessionToProfile: SESSIONS })
      await renderAiSettings(CONNECTION_PAGE)
      expect(screen.getByTestId(FIELDS.rebuild)).toBeDisabled()
      expect(screen.getByTestId('ai-reindex-status')).toHaveTextContent(progress)
    }
  )
})
