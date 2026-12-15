import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore } from '../../../../stores/settings-store'
import { createDeferred } from '../../../helpers/assertion-utils'
import { pickDropdownOption } from '../../../helpers/dropdown-test-utils'
import { ipc } from '../../../ipc-mock'
import {
  CHANGED_AI_ENDPOINT,
  CHAT_SELECTION,
  CONNECTION_CHANGES,
  CONNECTION_PAGE,
  DEFAULTS,
  DISABLED,
  ENABLED,
  FIELDS,
  INVALID_BUDGET,
  MODEL_RESPONSE,
  PARAMETERS,
  REASONING,
  STATUS,
} from './AiSettings.fixtures'
import { configureChat, renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(setupAiSettingsBeforeEach)

describe('AiSettings — Assistant', () => {
  it('mirrors the pending switch and routes setup to Connection & models', async () => {
    const user = userEvent.setup()
    await renderAiSettings()
    const toggle = within(screen.getByTestId(FIELDS.enabled)).getByRole('switch')
    expect(toggle).not.toBeChecked()
    expect(screen.getByText(STATUS.off)).toBeInTheDocument()
    expect(screen.queryByTestId(FIELDS.endpoint)).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toBeChecked()
    expect(useSettingsStore.getState().pendingChanges).toEqual(ENABLED)
    expect(screen.getByText(STATUS.setup)).toBeInTheDocument()
    expect(ipc.calls('list_ai_models')).toEqual([])
    await user.click(screen.getByRole('button', { name: STATUS.connect }))
    expect(useSettingsStore.getState().activeSection).toBe(CONNECTION_PAGE)
  })

  it('shows the server while loading, then readiness and the pending off state', async () => {
    const user = userEvent.setup()
    const response = createDeferred<typeof MODEL_RESPONSE>()
    ipc.override('list_ai_models', () => response.promise)
    configureChat(CHAT_SELECTION)
    await renderAiSettings()
    expect(await screen.findByText(STATUS.loading)).toBeInTheDocument()
    await act(async () => response.resolve(MODEL_RESPONSE))
    expect(await screen.findByText(STATUS.ready)).toBeInTheDocument()
    await user.click(within(screen.getByTestId(FIELDS.enabled)).getByRole('switch'))
    expect(screen.getByText(STATUS.off)).toBeInTheDocument()
    expect(useSettingsStore.getState().pendingChanges).toEqual(DISABLED)
  })

  it('asks for a chat model after discovery when none is selected', async () => {
    configureChat()
    await renderAiSettings()
    expect(await screen.findByText(STATUS.choose)).toBeInTheDocument()
  })

  it('names the server when model discovery fails', async () => {
    configureChat()
    ipc.override('list_ai_models', () => {
      throw new Error(STATUS.refused)
    })
    await renderAiSettings()
    expect(await screen.findByText(STATUS.failed)).toBeInTheDocument()
  })

  it('lets users configure reasoning while off and validates the Advanced thinking budget', async () => {
    const user = userEvent.setup()
    await renderAiSettings()
    expect(screen.getByTestId(FIELDS.reasoning)).toHaveTextContent(DEFAULTS.reasoning)
    await pickDropdownOption(FIELDS.reasoning, REASONING['ai.reasoningLevel'])
    const advanced = screen.getByRole('button', { name: /Advanced/ })
    expect(screen.queryByTestId(FIELDS.budget)).not.toBeInTheDocument()
    await user.click(advanced)
    const budget = screen.getByTestId(FIELDS.budget)
    await user.type(budget, INVALID_BUDGET)
    await user.tab()
    expect(await screen.findByTestId(`${FIELDS.budget}-error`)).toBeInTheDocument()
    await user.clear(budget)
    await user.type(budget, REASONING['ai.reasoningBudgetTokens'])
    await user.tab()
    expect(screen.queryByTestId(`${FIELDS.budget}-error`)).not.toBeInTheDocument()
    expect(useSettingsStore.getState().pendingChanges).toEqual(REASONING)
    await user.click(advanced)
    expect(screen.queryByTestId(FIELDS.budget)).not.toBeInTheDocument()
  })
})

describe('AiSettings — Connection & models', () => {
  it('allows preconfiguration while off and keeps pending parameters across collapse', async () => {
    const user = userEvent.setup()
    await renderAiSettings(CONNECTION_PAGE)
    expect(screen.queryByTestId(FIELDS.access)).not.toBeInTheDocument()
    const endpoint = screen.getByTestId(FIELDS.endpoint)
    await user.click(endpoint)
    await user.paste(CHANGED_AI_ENDPOINT)
    const parameters = screen.getByRole('button', { name: /Model parameters/ })
    expect(screen.queryByTestId(FIELDS.temperature)).not.toBeInTheDocument()
    expect(screen.queryByTestId(FIELDS.context)).not.toBeInTheDocument()
    await user.click(parameters)
    const temperature = screen.getByTestId(FIELDS.temperature)
    const context = screen.getByTestId(FIELDS.context)
    expect(temperature).toHaveDisplayValue(DEFAULTS.temperature)
    expect(context).toHaveDisplayValue(DEFAULTS.context)
    await user.clear(temperature)
    await user.type(temperature, PARAMETERS['ai.temperature'])
    await user.clear(context)
    await user.type(context, PARAMETERS['ai.contextWindow'])
    await user.click(parameters)
    expect(screen.queryByTestId(FIELDS.temperature)).not.toBeInTheDocument()
    expect(useSettingsStore.getState().pendingChanges).toEqual(CONNECTION_CHANGES)
    await user.click(parameters)
    expect(screen.getByTestId(FIELDS.temperature)).toHaveDisplayValue(PARAMETERS['ai.temperature'])
    expect(screen.getByTestId(FIELDS.context)).toHaveDisplayValue(PARAMETERS['ai.contextWindow'])
  })
})
