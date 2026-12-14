import { describe, it, expect } from 'vitest'
import { act } from '@testing-library/react'
import {
  AI_READ_TIMEOUT_ERROR,
  AI_REASONING_BUDGET_ERROR,
  useSettingsStore,
  SETTINGS_DEFAULTS,
  SETTINGS_VALIDATORS,
  RESULTS_MAX_ROWS_ERROR,
} from '../../../stores/settings-store'
import { registerSettingsStoreSetup } from './test-helpers'

const { mockSetSetting } = registerSettingsStoreSetup()

describe('useSettingsStore defaults and validation', () => {
  describe('results.tableTabsInBottomPanel', () => {
    it('has a default value of "false"', () => {
      expect(SETTINGS_DEFAULTS['results.tableTabsInBottomPanel']).toBe('false')
    })

    it('getSetting returns "false" when not set', () => {
      const { getSetting } = useSettingsStore.getState()
      expect(getSetting('results.tableTabsInBottomPanel')).toBe('false')
    })

    it('resetSection for results includes tableTabsInBottomPanel set to default', () => {
      useSettingsStore.setState({
        settings: { 'results.tableTabsInBottomPanel': 'true' },
        pendingChanges: {},
        isDirty: false,
      })

      useSettingsStore.getState().resetSection('results')

      const state = useSettingsStore.getState()
      expect(state.isDirty).toBe(true)
      expect(state.pendingChanges['results.tableTabsInBottomPanel']).toBe('false')
    })
  })

  describe('ai.embeddingEndpoint default', () => {
    it('has a default value of empty string', () => {
      expect(SETTINGS_DEFAULTS['ai.embeddingEndpoint']).toBe('')
    })

    it('getSetting returns empty string when not set', () => {
      expect(useSettingsStore.getState().getSetting('ai.embeddingEndpoint')).toBe('')
    })

    it('round-trips through setPendingChange/save/getEffectiveSetting', async () => {
      const store = useSettingsStore.getState()

      store.setPendingChange('ai.embeddingEndpoint', 'http://embeddings.local:8080/v1')
      expect(useSettingsStore.getState().getEffectiveSetting('ai.embeddingEndpoint')).toBe(
        'http://embeddings.local:8080/v1'
      )

      await useSettingsStore.getState().save()

      expect(mockSetSetting).toHaveBeenCalledWith(
        'ai.embeddingEndpoint',
        'http://embeddings.local:8080/v1'
      )
      const state = useSettingsStore.getState()
      expect(state.settings['ai.embeddingEndpoint']).toBe('http://embeddings.local:8080/v1')
      expect(state.getEffectiveSetting('ai.embeddingEndpoint')).toBe(
        'http://embeddings.local:8080/v1'
      )
      expect(state.pendingChanges).toEqual({})
    })

    it('is reset to default by resetSection("ai")', () => {
      useSettingsStore.setState({
        settings: { 'ai.embeddingEndpoint': 'http://embeddings.local:8080/v1' },
        pendingChanges: {},
        isDirty: false,
      })

      useSettingsStore.getState().resetSection('ai')

      expect(useSettingsStore.getState().pendingChanges['ai.embeddingEndpoint']).toBe('')
    })
  })

  describe('ai.retrieval defaults', () => {
    it('has default values for all ai.retrieval.* and ai.assistant.* keys', () => {
      expect(SETTINGS_DEFAULTS['ai.retrieval.topKPerQuery']).toBe('30')
      expect(SETTINGS_DEFAULTS['ai.retrieval.topN']).toBe('20')
      expect(SETTINGS_DEFAULTS['ai.retrieval.fkFanoutCap']).toBe('30')
      expect(SETTINGS_DEFAULTS['ai.retrieval.lexicalWeight']).toBe('0.2')
      expect(SETTINGS_DEFAULTS['ai.retrieval.embedRichText']).toBe('true')
      expect(SETTINGS_DEFAULTS['ai.retrieval.graphDepth']).toBe('2')
      expect(SETTINGS_DEFAULTS['ai.assistant.allowSelect']).toBe('false')
      expect(SETTINGS_DEFAULTS['ai.assistant.requireApproval']).toBe('true')
      expect(SETTINGS_DEFAULTS['ai.assistant.readTimeoutSeconds']).toBe('60')
      expect(SETTINGS_DEFAULTS['ai.reasoningLevel']).toBe('medium')
      expect(SETTINGS_DEFAULTS['ai.reasoningBudgetTokens']).toBe('')
    })

    it('getSetting returns defaults for ai.retrieval.* and ai.assistant.* keys when not set', () => {
      const { getSetting } = useSettingsStore.getState()
      expect(getSetting('ai.retrieval.topKPerQuery')).toBe('30')
      expect(getSetting('ai.retrieval.graphDepth')).toBe('2')
      expect(getSetting('ai.assistant.allowSelect')).toBe('false')
      expect(getSetting('ai.assistant.requireApproval')).toBe('true')
    })

    it('ai.retrieval.* keys map to the ai section', () => {
      useSettingsStore.getState().setPendingChange('ai.retrieval.topN', '5')
      expect(useSettingsStore.getState().pendingChanges['ai.retrieval.topN']).toBe('5')

      useSettingsStore.getState().resetSection('ai')
      expect(useSettingsStore.getState().pendingChanges['ai.retrieval.topN']).toBe('20')
    })
  })

  describe('results.maxRows (row ceiling) validation', () => {
    it('defaults to 100000 and keeps the 500-row page size default', () => {
      expect(SETTINGS_DEFAULTS['results.maxRows']).toBe('100000')
      expect(SETTINGS_DEFAULTS['results.pageSize']).toBe('500')
    })

    it.each([
      ['1000', null],
      ['1000000', null],
      [' 250000 ', null],
      ['999', RESULTS_MAX_ROWS_ERROR],
      ['1000001', RESULTS_MAX_ROWS_ERROR],
      ['12.5', RESULTS_MAX_ROWS_ERROR],
      ['', RESULTS_MAX_ROWS_ERROR],
      ['abc', RESULTS_MAX_ROWS_ERROR],
    ])('validates %j', (value, expected) => {
      expect(SETTINGS_VALIDATORS['results.maxRows'](value)).toBe(expected)
    })

    it('validateSetting records and clears the error without clamping the value', () => {
      act(() => useSettingsStore.getState().setPendingChange('results.maxRows', '50'))
      expect(useSettingsStore.getState().validationErrors).toEqual({})

      let valid = true
      act(() => {
        valid = useSettingsStore.getState().validateSetting('results.maxRows')
      })
      expect(valid).toBe(false)
      expect(useSettingsStore.getState().validationErrors['results.maxRows']).toBe(
        RESULTS_MAX_ROWS_ERROR
      )
      expect(useSettingsStore.getState().pendingChanges['results.maxRows']).toBe('50')

      act(() => useSettingsStore.getState().setPendingChange('results.maxRows', '5000'))
      act(() => {
        valid = useSettingsStore.getState().validateSetting('results.maxRows')
      })
      expect(valid).toBe(true)
      expect(useSettingsStore.getState().validationErrors).toEqual({})
      expect(useSettingsStore.getState().validateSetting('results.pageSize')).toBe(true)
    })

    it('save validates pending values and saves nothing while an error exists', async () => {
      act(() => {
        useSettingsStore.getState().setPendingChange('results.maxRows', '10')
        useSettingsStore.getState().setPendingChange('results.nullDisplay', '(null)')
      })
      await act(async () => {
        await useSettingsStore.getState().save()
      })
      expect(mockSetSetting).not.toHaveBeenCalled()
      expect(useSettingsStore.getState().validationErrors['results.maxRows']).toBe(
        RESULTS_MAX_ROWS_ERROR
      )
      expect(useSettingsStore.getState().isDirty).toBe(true)

      act(() => useSettingsStore.getState().setPendingChange('results.maxRows', '20000'))
      await act(async () => {
        await useSettingsStore.getState().save()
      })
      expect(mockSetSetting).toHaveBeenCalledWith('results.maxRows', '20000')
      expect(useSettingsStore.getState().validationErrors).toEqual({})
    })

    it('discard and resetSection clear validation errors', () => {
      act(() => {
        useSettingsStore.getState().setPendingChange('results.maxRows', '1')
        useSettingsStore.getState().validateSetting('results.maxRows')
      })
      act(() => useSettingsStore.getState().resetSection('results'))
      expect(useSettingsStore.getState().validationErrors).toEqual({})
      expect(useSettingsStore.getState().pendingChanges['results.maxRows']).toBe('100000')

      act(() => {
        useSettingsStore.getState().setPendingChange('results.maxRows', '1')
        useSettingsStore.getState().validateSetting('results.maxRows')
        useSettingsStore.getState().discard()
      })
      expect(useSettingsStore.getState().validationErrors).toEqual({})
    })
  })

  describe('AI reasoning budget and read timeout validation', () => {
    it.each([
      ['', null],
      ['   ', null],
      ['1024', null],
      ['131072', null],
      [' 4096 ', null],
      ['1023', AI_REASONING_BUDGET_ERROR],
      ['131073', AI_REASONING_BUDGET_ERROR],
      ['12.5', AI_REASONING_BUDGET_ERROR],
      ['abc', AI_REASONING_BUDGET_ERROR],
    ])('validates ai.reasoningBudgetTokens %j', (value, expected) => {
      expect(SETTINGS_VALIDATORS['ai.reasoningBudgetTokens'](value)).toBe(expected)
    })

    it.each([
      ['5', null],
      ['60', null],
      ['600', null],
      ['4', AI_READ_TIMEOUT_ERROR],
      ['601', AI_READ_TIMEOUT_ERROR],
      ['12.5', AI_READ_TIMEOUT_ERROR],
      ['', AI_READ_TIMEOUT_ERROR],
      ['abc', AI_READ_TIMEOUT_ERROR],
    ])('validates ai.assistant.readTimeoutSeconds %j', (value, expected) => {
      expect(SETTINGS_VALIDATORS['ai.assistant.readTimeoutSeconds'](value)).toBe(expected)
    })
  })
})
