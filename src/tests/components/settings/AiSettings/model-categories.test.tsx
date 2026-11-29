import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../stores/settings-store'
import { ipc } from '../../../ipc-mock'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import {
  CHANGED_AI_ENDPOINT,
  CHAT_ONLY_MODELS,
  EMBEDDING_ONLY_MODELS,
  LOCAL_AI_ENDPOINT,
  MOCK_MODELS_WITH_CATEGORIES,
  UNCATEGORIZED_AND_EMBED_MODELS,
} from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(() => {
  setupAiSettingsBeforeEach()
})

describe('AiSettings - Model Categories', () => {
  it('does not show model list section when endpoint is empty', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '' }))

    await renderAiSettings()
    expect(screen.queryByTestId('ai-model-list-section')).not.toBeInTheDocument()
  })

  it('auto-fetches models when AI is enabled and endpoint is set', async () => {
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()
    expect(ipc.calls('list_ai_models')).toEqual([{ endpoint: LOCAL_AI_ENDPOINT }])
  })

  it('shows loading state automatically during model fetch', async () => {
    ipc.override('list_ai_models', () => new Promise(() => {}))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()
    expect(screen.getByTestId('ai-models-loading')).toBeInTheDocument()
  })

  it('auto-shows model categories after fetching', async () => {
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-categories')).toBeInTheDocument()
    })
  })

  it('auto-shows error when listAiModels returns an error', async () => {
    ipc.override('list_ai_models', async () => {
      throw new Error('Connection refused')
    })

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-models-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('ai-models-error')).toHaveTextContent('Connection refused')
  })

  it('does not auto-fetch when AI is disabled', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'false', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()
    expect(ipc.calls('list_ai_models')).toEqual([])
  })

  it('does not auto-fetch when endpoint is empty', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '' }))

    await renderAiSettings()
    expect(ipc.calls('list_ai_models')).toEqual([])
  })

  it('re-fetches models when endpoint changes', async () => {
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(ipc.calls('list_ai_models')).toEqual([{ endpoint: LOCAL_AI_ENDPOINT }])
    })

    act(() => {
      resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': CHANGED_AI_ENDPOINT }))
    })

    await waitFor(() => {
      expect(ipc.calls('list_ai_models')).toEqual([
        { endpoint: LOCAL_AI_ENDPOINT },
        { endpoint: CHANGED_AI_ENDPOINT },
      ])
    })
  })

  it('renders two category sections after fetching models', async () => {
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-categories')).toBeInTheDocument()
    })

    expect(screen.getByTestId('ai-category-chat')).toBeInTheDocument()
    expect(screen.getByTestId('ai-category-embedding')).toBeInTheDocument()
  })

  it('renders the chat and embedding models in labelled radio groups with the selected cards checked', async () => {
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': LOCAL_AI_ENDPOINT,
        'ai.model': 'llama3',
        'ai.embeddingModel': 'nomic-embed-text',
      })
    )

    await renderAiSettings()

    const chatGrid = await screen.findByTestId('ai-chat-model-grid')
    const embeddingGrid = screen.getByTestId('ai-embedding-model-grid')
    expect(chatGrid).toContainElement(screen.getByTestId('ai-model-card-llama3'))
    expect(chatGrid).toContainElement(screen.getByTestId('ai-model-card-mistral'))
    expect(embeddingGrid).toContainElement(screen.getByTestId('ai-model-card-nomic-embed-text'))
    expect(screen.getByTestId('ai-category-chat-count')).toHaveTextContent('2')
    expect(screen.getByTestId('ai-category-embedding-count')).toHaveTextContent('1')
    expect(screen.getByTestId('ai-category-chat-label')).toHaveTextContent('Chat models')
    expect(screen.getByTestId('ai-category-embedding-label')).toHaveTextContent('Embedding models')

    expect(chatGrid).toHaveAttribute('role', 'radiogroup')
    expect(chatGrid).toHaveAttribute('aria-labelledby', 'ai-category-chat-label')
    expect(embeddingGrid).toHaveAttribute('role', 'radiogroup')
    expect(embeddingGrid).toHaveAttribute('aria-labelledby', 'ai-category-embedding-label')

    const llama3Card = screen.getByTestId('ai-model-card-llama3')
    const mistralCard = screen.getByTestId('ai-model-card-mistral')
    const embedCard = screen.getByTestId('ai-model-card-nomic-embed-text')
    expect(llama3Card).toHaveAttribute('role', 'radio')
    expect(llama3Card).toHaveAttribute('tabindex', '0')
    expect(llama3Card).toHaveAttribute('aria-checked', 'true')
    expect(mistralCard).toHaveAttribute('role', 'radio')
    expect(mistralCard).toHaveAttribute('aria-checked', 'false')
    expect(embedCard).toHaveAttribute('role', 'radio')
    expect(embedCard).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('ai-model-check-llama3')).toBeInTheDocument()
    expect(screen.getByTestId('ai-model-check-nomic-embed-text')).toBeInTheDocument()
    expect(screen.queryByTestId('ai-model-check-mistral')).not.toBeInTheDocument()
  })

  it('clicking a chat model card updates ai.model setting', async () => {
    const user = userEvent.setup()
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-card-llama3')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-model-card-llama3'))

    expect(useSettingsStore.getState().pendingChanges['ai.model']).toBe('llama3')
    expect(useSettingsStore.getState().pendingChanges['ai.embeddingModel']).toBeUndefined()
  })

  it('clicking an embedding model card updates ai.embeddingModel setting', async () => {
    const user = userEvent.setup()
    ipc.override('list_ai_models', () => ({ models: MOCK_MODELS_WITH_CATEGORIES }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-card-nomic-embed-text')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('ai-model-card-nomic-embed-text'))

    expect(useSettingsStore.getState().pendingChanges['ai.embeddingModel']).toBe('nomic-embed-text')
    expect(useSettingsStore.getState().pendingChanges['ai.model']).toBeUndefined()
  })

  it('shows empty state when no embedding models found', async () => {
    ipc.override('list_ai_models', () => ({ models: CHAT_ONLY_MODELS }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-categories')).toBeInTheDocument()
    })

    expect(screen.getByTestId('ai-embedding-empty-state')).toBeInTheDocument()
    expect(screen.getByTestId('ai-embedding-empty-state')).toHaveTextContent(
      'No embedding models found'
    )
  })

  it('shows empty state when no chat models found', async () => {
    ipc.override('list_ai_models', () => ({ models: EMBEDDING_ONLY_MODELS }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-categories')).toBeInTheDocument()
    })

    expect(screen.getByTestId('ai-chat-empty-state')).toBeInTheDocument()
    expect(screen.getByTestId('ai-chat-empty-state')).toHaveTextContent('No chat models found')
  })

  it('models without category default to chat', async () => {
    ipc.override('list_ai_models', () => ({ models: UNCATEGORIZED_AND_EMBED_MODELS }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-chat-model-grid')).toBeInTheDocument()
    })

    const chatGrid = screen.getByTestId('ai-chat-model-grid')
    expect(chatGrid).toContainElement(screen.getByTestId('ai-model-card-uncategorized'))
  })

  it('shows error when no models are returned', async () => {
    ipc.override('list_ai_models', () => ({ models: [] }))

    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-models-error')).toBeInTheDocument()
    })

    expect(screen.getByTestId('ai-models-error')).toHaveTextContent(
      'No models found at this endpoint.'
    )
  })
})
