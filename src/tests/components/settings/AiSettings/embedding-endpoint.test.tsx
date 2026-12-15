import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../stores/settings-store'
import { createDeferred } from '../../../helpers/assertion-utils'
import { pickDropdownOption, withOpenDropdown } from '../../../helpers/dropdown-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { ipc } from '../../../ipc-mock'
import {
  BOTH_REQUESTS,
  CHAT_SELECTION,
  CONNECTION_PAGE,
  EMBED_URL,
  EMBEDDING_REQUESTS,
  EMBEDDING_RESPONSE,
  EMBEDDING_SERVER,
  ENABLED,
  FIELDS,
  MODEL_RESPONSE,
  STATUS,
} from './AiSettings.fixtures'
import { configureChat, renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(setupAiSettingsBeforeEach)

describe('AiSettings — embedding server', () => {
  it('opens for a saved embedding URL even without a chat server', async () => {
    ipc.override('list_ai_models', () => EMBEDDING_RESPONSE)
    resetSettingsStore(settingsWith({ ...ENABLED, ...EMBEDDING_SERVER }))
    await renderAiSettings(CONNECTION_PAGE)
    expect(screen.getByTestId(FIELDS.embeddingEndpoint)).toHaveDisplayValue(EMBED_URL)
    await pickDropdownOption(FIELDS.embeddingModel, 'bge-large-en')
    expect(useSettingsStore.getState().pendingChanges['ai.embeddingModel']).toBe('bge-large-en')
    expect(ipc.calls('list_ai_models')).toEqual(EMBEDDING_REQUESTS)
  })

  it('uses the dedicated server until cleared, then reuses the chat response without refetching', async () => {
    const user = userEvent.setup()
    ipc.overrideArgs<{ endpoint: string }>('list_ai_models', ({ endpoint }) => {
      return endpoint === EMBED_URL ? EMBEDDING_RESPONSE : MODEL_RESPONSE
    })
    configureChat(EMBEDDING_SERVER)
    await renderAiSettings(CONNECTION_PAGE)
    await withOpenDropdown(FIELDS.embeddingModel, () => {
      expect(screen.getByTestId(`${FIELDS.embeddingModel}-option-bge-large-en`)).toBeInTheDocument()
      expect(
        screen.getByTestId(`${FIELDS.embeddingModel}-option-uncategorised-embed`)
      ).toBeInTheDocument()
      expect(
        screen.queryByTestId(`${FIELDS.embeddingModel}-option-chat-only`)
      ).not.toBeInTheDocument()
      expect(
        screen.queryByTestId(`${FIELDS.embeddingModel}-option-nomic-embed-text`)
      ).not.toBeInTheDocument()
    })
    await user.clear(screen.getByTestId(FIELDS.embeddingEndpoint))
    await user.tab()
    await withOpenDropdown(FIELDS.embeddingModel, () => {
      expect(
        screen.getByTestId(`${FIELDS.embeddingModel}-option-nomic-embed-text`)
      ).toBeInTheDocument()
      expect(
        screen.queryByTestId(`${FIELDS.embeddingModel}-option-bge-large-en`)
      ).not.toBeInTheDocument()
    })
    expect(useSettingsStore.getState().pendingChanges['ai.embeddingEndpoint']).toBe('')
    expect(ipc.calls('list_ai_models')).toEqual(BOTH_REQUESTS)
  })

  it('keeps chat usable while a separate embedding server loads and then fails', async () => {
    const response = createDeferred<typeof EMBEDDING_RESPONSE>()
    ipc.overrideArgs<{ endpoint: string }>('list_ai_models', ({ endpoint }) => {
      return endpoint === EMBED_URL ? response.promise : MODEL_RESPONSE
    })
    configureChat()
    const user = userEvent.setup()
    await renderAiSettings(CONNECTION_PAGE)
    const embeddings = screen.getByRole('button', { name: /Embeddings/ })
    await user.click(embeddings)
    await user.click(screen.getByTestId(FIELDS.embeddingEndpoint))
    await user.paste(EMBED_URL)
    await user.tab()
    expect(useSettingsStore.getState().pendingChanges['ai.embeddingEndpoint']).toBe(EMBED_URL)
    await waitFor(() => {
      expect(screen.getByTestId(FIELDS.embeddingModel)).toHaveTextContent(STATUS.loadingOption)
    })
    await pickDropdownOption(FIELDS.model, CHAT_SELECTION['ai.model'])
    await act(async () => response.reject(new Error(STATUS.embeddingFailed)))
    expect(await screen.findByTestId(`${FIELDS.embeddingModel}-error`)).toHaveTextContent(
      STATUS.embeddingFailed
    )
    expect(screen.queryByTestId(`${FIELDS.model}-error`)).not.toBeInTheDocument()
    expect(useSettingsStore.getState().pendingChanges['ai.model']).toBe(CHAT_SELECTION['ai.model'])
  })
})
