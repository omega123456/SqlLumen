import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiSettings } from '../../../../components/settings/AiSettings'
import { useSettingsStore } from '../../../../stores/settings-store'
import { ipc } from '../../../ipc-mock'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import {
  CHAT_FETCH_MODELS,
  EMBED_FETCH_MODELS,
  EMBED_URL,
  LOCAL_AI_ENDPOINT,
} from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

const CHAT_URL = LOCAL_AI_ENDPOINT

beforeEach(() => {
  setupAiSettingsBeforeEach()
})

describe('AiSettings - Embedding Base URL', () => {
  it('renders both URL fields with correct labels', async () => {
    await renderAiSettings()
    expect(screen.getByTestId('settings-ai-endpoint')).toBeInTheDocument()
    expect(screen.getByTestId('settings-ai-embedding-endpoint')).toBeInTheDocument()
    expect(screen.getByText('Chat Base URL')).toBeInTheDocument()
    expect(screen.getByText('Embedding Base URL (optional)')).toBeInTheDocument()
  })

  it('shows persistent fallback helper text under the embedding field', async () => {
    await renderAiSettings()
    expect(screen.getByTestId('ai-embedding-helper-text')).toHaveTextContent(
      'When blank, the chat URL is used for embeddings.'
    )
  })

  it('disables the embedding field when AI is off and enables it when on', async () => {
    const { rerender } = await renderAiSettings()
    expect(screen.getByTestId('settings-ai-embedding-endpoint')).toBeDisabled()

    act(() => {
      resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
    })
    rerender(<AiSettings />)
    expect(screen.getByTestId('settings-ai-embedding-endpoint')).not.toBeDisabled()
  })

  it('mirrors the typed chat URL as the embedding placeholder', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': CHAT_URL }))
    await renderAiSettings()
    const embedInput = screen.getByTestId<HTMLInputElement>('settings-ai-embedding-endpoint')
    expect(embedInput).toHaveAttribute('placeholder', CHAT_URL)
  })

  it('falls back to the default example placeholder when the chat URL is empty', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '' }))
    await renderAiSettings()
    const embedInput = screen.getByTestId<HTMLInputElement>('settings-ai-embedding-endpoint')
    expect(embedInput).toHaveAttribute('placeholder', LOCAL_AI_ENDPOINT)
  })

  it('editing the embedding field calls setPendingChange for ai.embeddingEndpoint', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
    await renderAiSettings()
    const embedInput = screen.getByTestId<HTMLInputElement>('settings-ai-embedding-endpoint')
    await user.clear(embedInput)
    await user.type(embedInput, EMBED_URL)
    expect(useSettingsStore.getState().pendingChanges['ai.embeddingEndpoint']).toBe(EMBED_URL)
  })

  it('renders the model picker for an embedding-only configuration (chat URL blank)', async () => {
    ipc.override('list_ai_models', () => ({ models: EMBED_FETCH_MODELS }))
    resetSettingsStore(
      settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': '', 'ai.embeddingEndpoint': EMBED_URL })
    )
    await renderAiSettings()
    expect(screen.getByTestId('ai-model-list-section')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByTestId('ai-model-categories')).toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-chat-empty-state')).toBeInTheDocument()
  })

  it('populates the embedding grid from the embedding fetch (incl. uncategorised models)', async () => {
    ipc.overrideArgs<{ endpoint?: string }>('list_ai_models', (args) => {
      if (args?.endpoint === EMBED_URL) return { models: EMBED_FETCH_MODELS }
      return { models: CHAT_FETCH_MODELS }
    })
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': CHAT_URL,
        'ai.embeddingEndpoint': EMBED_URL,
      })
    )
    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-embedding-model-grid')).toBeInTheDocument()
    })
    const embeddingGrid = screen.getByTestId('ai-embedding-model-grid')
    expect(embeddingGrid).toContainElement(screen.getByTestId('ai-model-card-bge-large-en'))
    expect(embeddingGrid).toContainElement(screen.getByTestId('ai-model-card-uncategorised-embed'))
    expect(screen.queryByTestId('ai-model-card-nomic-embed-text')).not.toBeInTheDocument()
  })

  it('shows an independent loading state for the embedding fetch only', async () => {
    ipc.overrideArgs<{ endpoint?: string }>('list_ai_models', (args) => {
      if (args?.endpoint === EMBED_URL) return new Promise(() => {})
      return { models: CHAT_FETCH_MODELS }
    })
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': CHAT_URL,
        'ai.embeddingEndpoint': EMBED_URL,
      })
    )
    await renderAiSettings()
    expect(screen.getByTestId('ai-embedding-models-loading')).toBeInTheDocument()
    expect(screen.getByTestId('ai-embedding-models-region')).toContainElement(
      screen.getByTestId('ai-embedding-models-loading')
    )
  })

  it('scopes an embedding fetch error to the embedding region, not the chat grid', async () => {
    ipc.overrideArgs<{ endpoint?: string }>('list_ai_models', (args) => {
      if (args?.endpoint === EMBED_URL) throw new Error('Embedding endpoint unreachable')
      return { models: CHAT_FETCH_MODELS }
    })
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': CHAT_URL,
        'ai.embeddingEndpoint': EMBED_URL,
      })
    )
    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-embedding-models-error')).toBeInTheDocument()
    })
    expect(screen.getByTestId('ai-embedding-models-error')).toHaveTextContent(
      'Embedding endpoint unreachable'
    )
    expect(screen.queryByTestId('ai-models-error')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-chat-model-grid')).toBeInTheDocument()
  })

  it('reverts to chat-fetch embedding models instantly when the embedding URL is cleared', async () => {
    ipc.overrideArgs<{ endpoint?: string }>('list_ai_models', (args) => {
      if (args?.endpoint === EMBED_URL) return { models: EMBED_FETCH_MODELS }
      return { models: CHAT_FETCH_MODELS }
    })
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': CHAT_URL,
        'ai.embeddingEndpoint': EMBED_URL,
      })
    )
    await renderAiSettings()

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-card-bge-large-en')).toBeInTheDocument()
    })

    const callsAfterSet = [...ipc.calls('list_ai_models')]

    act(() => {
      resetSettingsStore(
        settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': CHAT_URL, 'ai.embeddingEndpoint': '' })
      )
    })

    await waitFor(() => {
      expect(screen.getByTestId('ai-model-card-nomic-embed-text')).toBeInTheDocument()
    })
    expect(screen.queryByTestId('ai-model-card-bge-large-en')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-embedding-models-loading')).not.toBeInTheDocument()
    expect(screen.queryByTestId('ai-embedding-models-error')).not.toBeInTheDocument()
    expect(ipc.calls('list_ai_models')).toEqual(callsAfterSet)
  })

  it('does not fetch embedding models when the embedding URL is blank', async () => {
    ipc.override('list_ai_models', () => ({ models: CHAT_FETCH_MODELS }))
    resetSettingsStore(
      settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': CHAT_URL, 'ai.embeddingEndpoint': '' })
    )
    await renderAiSettings()
    expect(ipc.calls('list_ai_models')).toEqual([{ endpoint: CHAT_URL }])
  })
})
