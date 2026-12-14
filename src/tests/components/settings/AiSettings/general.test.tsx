import { describe, it, expect, beforeEach } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../../stores/settings-store'
import { checkboxIn } from '../../../helpers/dom-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import { LOCAL_AI_ENDPOINT } from './AiSettings.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

beforeEach(() => {
  setupAiSettingsBeforeEach()
})

describe('AiSettings', () => {
  it('renders the disabled AI section with reasoning, thinking budget, read timeout, and no obsolete controls', async () => {
    await renderAiSettings()

    expect(screen.getByTestId('settings-ai')).toBeInTheDocument()
    expect(screen.getByText('Enable AI')).toBeInTheDocument()
    expect(
      within(screen.getByTestId('settings-section-connection')).getByText('Connection')
    ).toBeInTheDocument()
    expect(screen.getByText('Generation')).toBeInTheDocument()
    expect(screen.getByText('Enable AI assistant')).toBeInTheDocument()
    expect(screen.getByText('Chat Base URL')).toBeInTheDocument()
    expect(screen.getByText('Embedding Base URL (optional)')).toBeInTheDocument()
    expect(screen.getByText('Temperature')).toBeInTheDocument()
    expect(screen.getByText('Reasoning')).toBeInTheDocument()
    expect(screen.getByText('Thinking budget')).toBeInTheDocument()
    expect(screen.getByText('Read timeout (seconds)')).toBeInTheDocument()

    expect(screen.queryByTestId('settings-ai-max-tokens')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-ai-prefer-responses-api')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-ai-enable-reasoning')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-ai-retrieval-rerank')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-ai-retrieval-feedback-boost')).not.toBeInTheDocument()

    expect(checkboxIn('settings-ai-enabled')).not.toBeChecked()
    expect(screen.getByTestId('settings-ai-endpoint')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).toHaveDisplayValue('0.3')
    expect(screen.getByTestId('settings-ai-reasoning-level')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-reasoning-level')).toHaveTextContent('Medium')
    expect(screen.getByTestId('settings-ai-reasoning-budget')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-reasoning-budget')).toHaveAttribute(
      'placeholder',
      'Level default'
    )
    expect(screen.getByTestId('settings-ai-read-timeout')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-read-timeout')).toHaveDisplayValue('60')
    expect(screen.getByTestId('settings-ai').children[1]).toHaveAttribute('data-state', 'disabled')
    expect(screen.queryByTestId('ai-model-list-section')).not.toBeInTheDocument()
  })

  it('renders the enabled AI section with editable fields, helper text and the model list', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    expect(screen.getByTestId('settings-ai-endpoint')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-reasoning-level')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-reasoning-budget')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-read-timeout')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai').children[1]).toHaveAttribute('data-state', 'enabled')
    expect(screen.queryByTestId('settings-ai-model')).not.toBeInTheDocument()
    expect(screen.queryByText('Model name')).not.toBeInTheDocument()
    expect(screen.getByTestId('ai-helper-text')).toHaveTextContent(
      'Models are grouped by type. The chat model must support native tool calling; an embedding model is optional and only enables semantic schema search.'
    )
    expect(screen.getByTestId('ai-model-list-section')).toBeInTheDocument()
  })

  it('toggling AI off disables the other fields and toggling it on enables them again', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
    await renderAiSettings()
    expect(screen.getByTestId('settings-ai-endpoint')).not.toBeDisabled()
    const checkbox = checkboxIn('settings-ai-enabled')

    await user.click(checkbox)

    await waitFor(() => {
      expect(screen.getByTestId('settings-ai-endpoint')).toBeDisabled()
    })
    expect(useSettingsStore.getState().pendingChanges['ai.enabled']).toBe('false')

    await user.click(checkbox)

    await waitFor(() => {
      expect(screen.getByTestId('settings-ai-endpoint')).not.toBeDisabled()
    })
    expect(screen.getByTestId('settings-ai-temperature')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-reasoning-budget')).not.toBeDisabled()
    expect(useSettingsStore.getState().pendingChanges['ai.enabled']).toBe('true')
  })

  it('sets pending changes and validates reasoning level, thinking budget, and read timeout', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
    await renderAiSettings()

    const endpointInput = screen.getByTestId('settings-ai-endpoint')
    await user.clear(endpointInput)
    await user.type(endpointInput, 'https://api.example.com/v1')
    const tempInput = screen.getByTestId('settings-ai-temperature')
    await user.clear(tempInput)
    await user.type(tempInput, '0.7')

    await user.click(screen.getByTestId('settings-ai-reasoning-level'))
    await user.click(screen.getByTestId('settings-ai-reasoning-level-option-high'))

    const budgetInput = screen.getByTestId('settings-ai-reasoning-budget')
    await user.type(budgetInput, '500')
    await user.tab()
    expect(screen.getByTestId('settings-ai-reasoning-budget-error')).toBeInTheDocument()

    await user.clear(budgetInput)
    await user.type(budgetInput, '8192')
    await user.tab()
    expect(screen.queryByTestId('settings-ai-reasoning-budget-error')).not.toBeInTheDocument()

    const timeoutInput = screen.getByTestId('settings-ai-read-timeout')
    await user.clear(timeoutInput)
    await user.type(timeoutInput, '2')
    await user.tab()
    expect(screen.getByTestId('settings-ai-read-timeout-error')).toBeInTheDocument()

    await user.clear(timeoutInput)
    await user.type(timeoutInput, '120')
    await user.tab()
    expect(screen.queryByTestId('settings-ai-read-timeout-error')).not.toBeInTheDocument()

    const { pendingChanges } = useSettingsStore.getState()
    expect(pendingChanges['ai.endpoint']).toBe('https://api.example.com/v1')
    expect(pendingChanges['ai.temperature']).toBe('0.7')
    expect(pendingChanges['ai.reasoningLevel']).toBe('high')
    expect(pendingChanges['ai.reasoningBudgetTokens']).toBe('8192')
    expect(pendingChanges['ai.assistant.readTimeoutSeconds']).toBe('120')
  })

  it('reset section restores AI defaults', async () => {
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': 'https://custom.api.com',
        'ai.model': 'custom-model',
        'ai.embeddingModel': 'custom-embed',
        'ai.temperature': '1.0',
        'ai.reasoningLevel': 'high',
        'ai.reasoningBudgetTokens': '8192',
        'ai.assistant.readTimeoutSeconds': '120',
      })
    )

    useSettingsStore.getState().resetSection('ai')

    const state = useSettingsStore.getState()
    expect(state.pendingChanges['ai.enabled']).toBe('false')
    expect(state.pendingChanges['ai.endpoint']).toBe('')
    expect(state.pendingChanges['ai.model']).toBe('')
    expect(state.pendingChanges['ai.embeddingModel']).toBe('')
    expect(state.pendingChanges['ai.temperature']).toBe('0.3')
    expect(state.pendingChanges['ai.reasoningLevel']).toBe('medium')
    expect(state.pendingChanges['ai.reasoningBudgetTokens']).toBe('')
    expect(state.pendingChanges['ai.assistant.readTimeoutSeconds']).toBe('60')
    expect(state.isDirty).toBe(true)
  })

  it('shows pending values over saved values', async () => {
    useSettingsStore.setState({
      settings: { ...SETTINGS_DEFAULTS, 'ai.enabled': 'true', 'ai.endpoint': 'https://saved.com' },
      pendingChanges: { 'ai.endpoint': 'https://pending.com' },
      isDirty: true,
    })

    await renderAiSettings()
    const endpointInput = screen.getByTestId<HTMLInputElement>('settings-ai-endpoint')
    expect(endpointInput.value).toBe('https://pending.com')
  })

  describe('Memory subsection (default /remember scope)', () => {
    it('renders the Memory section with the default-scope dropdown', async () => {
      await renderAiSettings()
      expect(screen.getByTestId('settings-section-memory')).toBeInTheDocument()
      expect(screen.getByTestId('settings-ai-remember-scope')).toBeInTheDocument()
    })

    it('defaults the dropdown to the Connection scope', async () => {
      await renderAiSettings()
      const trigger = screen.getByTestId('settings-ai-remember-scope')
      expect(trigger).toHaveTextContent('Connection')
    })

    it('changing the dropdown sets the ai.rememberScope pending value', async () => {
      const user = userEvent.setup()
      resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))

      await renderAiSettings()
      await user.click(screen.getByTestId('settings-ai-remember-scope'))
      await user.click(screen.getByTestId('settings-ai-remember-scope-option-global'))

      await waitFor(() => {
        expect(useSettingsStore.getState().pendingChanges['ai.rememberScope']).toBe('global')
      })
    })

    it('reflects the saved scope value as "Always ask"', async () => {
      resetSettingsStore(settingsWith({ 'ai.rememberScope': 'ask' }))
      await renderAiSettings()
      expect(screen.getByTestId('settings-ai-remember-scope')).toHaveTextContent('Always ask')
    })
  })
})
