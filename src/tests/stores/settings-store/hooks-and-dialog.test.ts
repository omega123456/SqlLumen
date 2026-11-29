import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSettingsStore, useSettingValue } from '../../../stores/settings-store'
import { registerSettingsStoreSetup } from './test-helpers'

registerSettingsStoreSetup()

describe('useSettingsStore hooks and dialog state', () => {
  describe('setActiveSection', () => {
    it('updates the active section', () => {
      useSettingsStore.getState().setActiveSection('editor')
      expect(useSettingsStore.getState().activeSection).toBe('editor')

      useSettingsStore.getState().setActiveSection('shortcuts')
      expect(useSettingsStore.getState().activeSection).toBe('shortcuts')
    })
  })

  describe('useSettingValue', () => {
    it('returns default when neither pending nor loaded', () => {
      const { result } = renderHook(() => useSettingValue('editor.wordWrap'))
      expect(result.current).toBe('false')
    })

    it('returns loaded value over default', () => {
      useSettingsStore.setState({ settings: { 'editor.wordWrap': 'true' } })
      const { result } = renderHook(() => useSettingValue('editor.wordWrap'))
      expect(result.current).toBe('true')
    })

    it('returns pending value over loaded value', () => {
      useSettingsStore.setState({
        settings: { 'editor.wordWrap': 'true' },
        pendingChanges: { 'editor.wordWrap': 'false' },
      })
      const { result } = renderHook(() => useSettingValue('editor.wordWrap'))
      expect(result.current).toBe('false')
    })

    it('re-renders when pendingChanges updates (toggle on then off)', () => {
      const { result } = renderHook(() => useSettingValue('editor.wordWrap'))
      expect(result.current).toBe('false')

      act(() => {
        useSettingsStore.getState().setPendingChange('editor.wordWrap', 'true')
      })
      expect(result.current).toBe('true')

      act(() => {
        useSettingsStore.getState().setPendingChange('editor.wordWrap', 'false')
      })
      expect(result.current).toBe('false')
    })

    it('returns empty string for unknown keys', () => {
      const { result } = renderHook(() => useSettingValue('nonexistent.key'))
      expect(result.current).toBe('')
    })
  })

  describe('dialog state', () => {
    it('isDialogOpen defaults to false', () => {
      expect(useSettingsStore.getState().isDialogOpen).toBe(false)
    })

    it('openDialog() sets isDialogOpen to true', () => {
      useSettingsStore.getState().openDialog()
      expect(useSettingsStore.getState().isDialogOpen).toBe(true)
    })

    it('openDialog("ai") sets isDialogOpen to true and dialogSection to "ai"', () => {
      useSettingsStore.getState().openDialog('ai')
      expect(useSettingsStore.getState().isDialogOpen).toBe(true)
      expect(useSettingsStore.getState().dialogSection).toBe('ai')
    })

    it('closeDialog() sets isDialogOpen to false', () => {
      useSettingsStore.getState().openDialog()
      expect(useSettingsStore.getState().isDialogOpen).toBe(true)

      useSettingsStore.getState().closeDialog()
      expect(useSettingsStore.getState().isDialogOpen).toBe(false)
    })
  })
})
