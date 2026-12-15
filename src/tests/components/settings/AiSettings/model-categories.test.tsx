import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../stores/settings-store'
import { createDeferred } from '../../../helpers/assertion-utils'
import { pickDropdownOption, withOpenDropdown } from '../../../helpers/dropdown-test-utils'
import { ipc } from '../../../ipc-mock'
import {
  BOTH_SELECTIONS,
  CHANGED_AI_ENDPOINT,
  CHANGED_REQUESTS,
  CHAT_REQUESTS,
  CHAT_SELECTION,
  CONNECTION_PAGE,
  EMBEDDING_SELECTION,
  EMPTY_RESPONSE,
  FIELDS,
  MODEL_RESPONSE,
  STATUS,
} from './AiSettings.fixtures'
import { configureChat, renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(setupAiSettingsBeforeEach)

describe('AiSettings — model dropdowns', () => {
  it('offers uncategorized models for chat only and stages independent selections from one request', async () => {
    const user = userEvent.setup()
    configureChat()
    await renderAiSettings(CONNECTION_PAGE)
    await withOpenDropdown(FIELDS.model, () => {
      expect(screen.getByTestId(`${FIELDS.model}-option-uncategorized`)).toBeInTheDocument()
      expect(
        screen.queryByTestId(`${FIELDS.model}-option-nomic-embed-text`)
      ).not.toBeInTheDocument()
    })
    await pickDropdownOption(FIELDS.model, CHAT_SELECTION['ai.model'])
    expect(useSettingsStore.getState().pendingChanges).toEqual(CHAT_SELECTION)

    expect(screen.queryByTestId(FIELDS.embeddingModel)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Embeddings/ }))
    await withOpenDropdown(FIELDS.embeddingModel, () => {
      expect(
        screen.getByTestId(`${FIELDS.embeddingModel}-option-nomic-embed-text`)
      ).toBeInTheDocument()
      expect(screen.queryByTestId(`${FIELDS.embeddingModel}-option-llama3`)).not.toBeInTheDocument()
      expect(
        screen.queryByTestId(`${FIELDS.embeddingModel}-option-uncategorized`)
      ).not.toBeInTheDocument()
    })
    await pickDropdownOption(FIELDS.embeddingModel, EMBEDDING_SELECTION['ai.embeddingModel'])
    expect(useSettingsStore.getState().pendingChanges).toEqual(BOTH_SELECTIONS)
    expect(ipc.calls('list_ai_models')).toEqual(CHAT_REQUESTS)
  })

  it('shows loading in the chat dropdown and reloads from a pending endpoint instead of the saved one', async () => {
    const user = userEvent.setup()
    const response = createDeferred<typeof MODEL_RESPONSE>()
    ipc.override('list_ai_models', () => response.promise)
    configureChat()
    await renderAiSettings(CONNECTION_PAGE)
    await waitFor(() =>
      expect(screen.getByTestId(FIELDS.model)).toHaveTextContent(STATUS.loadingOption)
    )
    await act(async () => response.resolve(MODEL_RESPONSE))
    const endpoint = screen.getByTestId(FIELDS.endpoint)
    await user.clear(endpoint)
    await user.paste(CHANGED_AI_ENDPOINT)
    await user.tab()
    await waitFor(() => expect(ipc.calls('list_ai_models')).toEqual(CHANGED_REQUESTS))
    expect(endpoint).toHaveDisplayValue(CHANGED_AI_ENDPOINT)
    expect(useSettingsStore.getState().pendingChanges['ai.endpoint']).toBe(CHANGED_AI_ENDPOINT)
  })

  it('reports a failed fetch beside the chat dropdown', async () => {
    ipc.override('list_ai_models', () => {
      throw new Error(STATUS.refused)
    })
    configureChat()
    await renderAiSettings(CONNECTION_PAGE)
    expect(await screen.findByTestId(`${FIELDS.model}-error`)).toHaveTextContent(STATUS.refused)
  })

  it('explains an empty model response beside the chat dropdown', async () => {
    ipc.override('list_ai_models', () => EMPTY_RESPONSE)
    configureChat()
    await renderAiSettings(CONNECTION_PAGE)
    expect(await screen.findByTestId(`${FIELDS.model}-error`)).toHaveTextContent(STATUS.empty)
  })
})
