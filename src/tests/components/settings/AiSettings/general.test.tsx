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
  it('renders the disabled AI section with its labels, defaults and toggles', async () => {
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
    expect(screen.getByText('Max tokens')).toBeInTheDocument()

    expect(checkboxIn('settings-ai-enabled')).not.toBeChecked()
    expect(checkboxIn('settings-ai-enable-reasoning')).toBeChecked()
    expect(checkboxIn('settings-ai-prefer-responses-api')).not.toBeChecked()

    expect(screen.getByTestId('settings-ai-endpoint')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).toHaveDisplayValue('0.3')
    expect(screen.getByTestId('settings-ai-max-tokens')).toBeDisabled()
    expect(screen.getByTestId('settings-ai-max-tokens')).toHaveDisplayValue('32000')
    expect(screen.getByTestId('settings-ai').children[1]).toHaveAttribute('data-state', 'disabled')
    expect(screen.queryByTestId('ai-model-list-section')).not.toBeInTheDocument()
  })

  it('renders the enabled AI section with editable fields, helper text and the model list', async () => {
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true', 'ai.endpoint': LOCAL_AI_ENDPOINT }))

    await renderAiSettings()

    expect(screen.getByTestId('settings-ai-endpoint')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-temperature')).not.toBeDisabled()
    expect(screen.getByTestId('settings-ai-max-tokens')).not.toBeDisabled()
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
    expect(screen.getByTestId('settings-ai-max-tokens')).not.toBeDisabled()
    expect(useSettingsStore.getState().pendingChanges['ai.enabled']).toBe('true')
  })

  it('sets pending changes when the endpoint, temperature and max tokens are modified', async () => {
    const user = userEvent.setup()
    resetSettingsStore(settingsWith({ 'ai.enabled': 'true' }))
    await renderAiSettings()

    const endpointInput = screen.getByTestId('settings-ai-endpoint')
    await user.clear(endpointInput)
    await user.type(endpointInput, 'https://api.example.com/v1')
    const tempInput = screen.getByTestId('settings-ai-temperature')
    await user.clear(tempInput)
    await user.type(tempInput, '0.7')
    const maxTokensInput = screen.getByTestId('settings-ai-max-tokens')
    await user.clear(maxTokensInput)
    await user.type(maxTokensInput, '4096')

    const { pendingChanges } = useSettingsStore.getState()
    expect(pendingChanges['ai.endpoint']).toBe('https://api.example.com/v1')
    expect(pendingChanges['ai.temperature']).toBe('0.7')
    expect(pendingChanges['ai.maxTokens']).toBe('4096')
  })

  it('reset section restores AI defaults', async () => {
    resetSettingsStore(
      settingsWith({
        'ai.enabled': 'true',
        'ai.endpoint': 'https://custom.api.com',
        'ai.model': 'custom-model',
        'ai.embeddingModel': 'custom-embed',
        'ai.temperature': '1.0',
        'ai.maxTokens': '8192',
      })
    )

    useSettingsStore.getState().resetSection('ai')

    const state = useSettingsStore.getState()
    expect(state.pendingChanges['ai.enabled']).toBe('false')
    expect(state.pendingChanges['ai.endpoint']).toBe('')
    expect(state.pendingChanges['ai.model']).toBe('')
    expect(state.pendingChanges['ai.embeddingModel']).toBe('')
    expect(state.pendingChanges['ai.temperature']).toBe('0.3')
    expect(state.pendingChanges['ai.maxTokens']).toBe('32000')
    expect(state.isDirty).toBe(true)
  })

  it('toggling reasoning off and the responses api on sets pending changes', async () => {
    const user = userEvent.setup()
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, 'ai.enabled': 'true' },
    })
    await renderAiSettings()

    await user.click(checkboxIn('settings-ai-enable-reasoning'))
    await user.click(checkboxIn('settings-ai-prefer-responses-api'))

    const { pendingChanges } = useSettingsStore.getState()
    expect(pendingChanges['ai.enableReasoning']).toBe('false')
    expect(pendingChanges['ai.preferResponsesApi']).toBe('true')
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
