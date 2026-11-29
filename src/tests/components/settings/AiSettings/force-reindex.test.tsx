import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSchemaIndexStore } from '../../../../stores/schema-index-store'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { LOCAL_AI_ENDPOINT, REINDEX_CONNECTION_STATES } from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(() => {
  setupAiSettingsBeforeEach()
})

describe('AiSettings - Force Reindex', () => {
  it('shows Force Reindex button when AI is enabled and endpoint is set', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    expect(screen.getByTestId('ai-reindex-row')).toBeInTheDocument()
    expect(screen.getByTestId('ai-force-reindex-btn')).toBeInTheDocument()
  })

  it('does not show Force Reindex button when AI is disabled', async () => {
    await renderAiSettings()
    expect(screen.queryByTestId('ai-force-reindex-btn')).not.toBeInTheDocument()
  })

  it('does not show Force Reindex button when endpoint is empty', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '' }))
    await renderAiSettings()
    expect(screen.queryByTestId('ai-force-reindex-btn')).not.toBeInTheDocument()
  })

  it('clicking Force Reindex button opens confirm dialog', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    await user.click(screen.getByTestId('ai-force-reindex-btn'))
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    expect(screen.getByText('Force reindex vector DB')).toBeInTheDocument()
  })

  it('cancelling the confirm dialog closes it without calling forceRebuild', async () => {
    const user = userEvent.setup()
    const mockForceRebuild = vi.fn().mockResolvedValue(undefined)
    useSchemaIndexStore.setState({
      sessionToProfile: { 'session-1': 'profile-1' },
      forceRebuild: mockForceRebuild,
    })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    await user.click(screen.getByTestId('ai-force-reindex-btn'))
    await user.click(screen.getByTestId('confirm-cancel-button'))
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    expect(mockForceRebuild).not.toHaveBeenCalled()
  })

  it('confirming reindex calls forceRebuild for each registered session', async () => {
    const user = userEvent.setup()
    const mockForceRebuild = vi.fn().mockResolvedValue(undefined)
    useSchemaIndexStore.setState({
      sessionToProfile: {
        'session-1': 'profile-1',
        'session-2': 'profile-2',
      },
      forceRebuild: mockForceRebuild,
    })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    await user.click(screen.getByTestId('ai-force-reindex-btn'))
    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => {
      expect(mockForceRebuild).toHaveBeenCalledWith('session-1')
      expect(mockForceRebuild).toHaveBeenCalledWith('session-2')
    })
  })

  it('confirm dialog closes after successful reindex', async () => {
    const user = userEvent.setup()
    const mockForceRebuild = vi.fn().mockResolvedValue(undefined)
    useSchemaIndexStore.setState({
      sessionToProfile: { 'session-1': 'profile-1' },
      forceRebuild: mockForceRebuild,
    })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    await user.click(screen.getByTestId('ai-force-reindex-btn'))
    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => {
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    })
  })

  it('calls forceRebuild with no sessions when sessionToProfile is empty', async () => {
    const user = userEvent.setup()
    const mockForceRebuild = vi.fn().mockResolvedValue(undefined)
    useSchemaIndexStore.setState({
      sessionToProfile: {},
      forceRebuild: mockForceRebuild,
    })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    await user.click(screen.getByTestId('ai-force-reindex-btn'))
    await user.click(screen.getByTestId('confirm-confirm-button'))
    await waitFor(() => {
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument()
    })
    expect(mockForceRebuild).not.toHaveBeenCalled()
  })

  it('disables the Force Reindex button when any connection is building', async () => {
    useSchemaIndexStore.setState({ connections: REINDEX_CONNECTION_STATES.buildingDefault })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    const button = screen.getByTestId('ai-force-reindex-btn')
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('Reindexing...')
  })

  it('shows inline reindex status with embedding phase progress', async () => {
    useSchemaIndexStore.setState({ connections: REINDEX_CONNECTION_STATES.embeddingProgress })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    const status = screen.getByTestId('ai-reindex-status')
    expect(status).toHaveTextContent('Indexing 7/20 tables (1 connection)...')
  })

  it('shows inline reindex status with loading_schema phase', async () => {
    useSchemaIndexStore.setState({
      connections: REINDEX_CONNECTION_STATES.loadingSchemaTwoConnections,
    })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    expect(screen.getByTestId('ai-reindex-status')).toHaveTextContent(
      'Reading schema (5 tables, 2 connections)...'
    )
  })

  it('shows inline reindex status with finalizing phase', async () => {
    useSchemaIndexStore.setState({ connections: REINDEX_CONNECTION_STATES.finalizingProgress })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    expect(screen.getByTestId('ai-reindex-status')).toHaveTextContent(
      'Finalizing 20/20 steps (1 connection)...'
    )
  })

  it('does not show inline reindex status when no builds are active', async () => {
    useSchemaIndexStore.setState({ connections: REINDEX_CONNECTION_STATES.readyConnection })
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))
    await renderAiSettings()
    expect(screen.queryByTestId('ai-reindex-status')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-force-reindex-btn')).not.toBeDisabled()
  })
})
