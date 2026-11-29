import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { MonacoEditorWrapper } from '../../../../components/query-editor/MonacoEditorWrapper'
import { useQueryStore } from '../../../../stores/query-store'
import { useSettingsStore } from '../../../../stores/settings-store'
import { DEFAULT_SHORTCUTS, useShortcutStore } from '../../../../stores/shortcut-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  DEFAULT_FONT_SIZE_PX,
  CUSTOM_FONT_SIZE_PX,
  UPDATED_FONT_SIZE_PX,
  F9_KEYBINDING,
  F12_KEYBINDING,
  CTRL_CMD_T_KEYBINDING,
  CTRL_CMD_SHIFT_N_KEYBINDING,
  FIND_REPLACE_KEYBINDINGS,
  capturedAddCommandHandlers,
  capturedActions,
  mockFindReplaceRun,
  mockEditorInstance,
  mockEditorComponent,
  setUpMonacoEditorWrapperTest,
} from './test-helpers'

beforeEach(() => {
  setUpMonacoEditorWrapperTest()
})

describe('MonacoEditorWrapper', () => {
  // -----------------------------------------------------------------------
  // Settings integration tests
  // -----------------------------------------------------------------------

  describe('settings integration', () => {
    it('registers F9, F12, and CtrlCmd+T keybindings via addCommand on mount', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(mockEditorInstance.addCommand.mock.calls).toEqual([
        [F9_KEYBINDING, expect.any(Function)],
        [F12_KEYBINDING, expect.any(Function)],
        [CTRL_CMD_T_KEYBINDING, expect.any(Function)],
      ])
    })

    it('applies default editor settings to Monaco options', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.fontFamily).toContain('JetBrains Mono')
      expect(props.options.fontSize).toBe(DEFAULT_FONT_SIZE_PX)
    })

    it('applies custom editor settings from settings store', () => {
      useSettingsStore.setState({
        settings: {
          'editor.fontFamily': 'Fira Code',
          'editor.fontSize': String(CUSTOM_FONT_SIZE_PX),
          'editor.lineHeight': '2.0',
          'editor.wordWrap': 'true',
          'editor.minimap': 'true',
          'editor.lineNumbers': 'false',
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastCall = mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1]
      const props = lastCall[0]
      expect(props.options.fontFamily).toContain('Fira Code')
      expect(props.options.fontSize).toBe(CUSTOM_FONT_SIZE_PX)
      expect(props.options.wordWrap).toBe('on')
      expect(props.options.minimap).toEqual({ enabled: true })
      expect(props.options.lineNumbers).toBe('off')
    })

    it('keeps the options reference stable across unrelated re-renders', () => {
      useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 1')
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      const lastOptions = () =>
        mockEditorComponent.mock.calls[mockEditorComponent.mock.calls.length - 1][0].options
      const initialOptions = lastOptions()

      act(() => {
        useQueryStore.getState().setContent(TEST_TAB_ID, 'SELECT 2')
      })
      expect(screen.getByTestId('monaco-editor')).toHaveValue('SELECT 2')
      expect(lastOptions()).toBe(initialOptions)

      act(() => {
        useSettingsStore.setState({
          settings: { 'editor.fontSize': String(UPDATED_FONT_SIZE_PX) },
        })
      })
      expect(lastOptions()).not.toBe(initialOptions)
      expect(lastOptions().fontSize).toBe(UPDATED_FONT_SIZE_PX)
    })

    it('registers the current shortcut-store binding for new-query-tab', () => {
      useShortcutStore.setState({
        shortcuts: {
          ...DEFAULT_SHORTCUTS,
          'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
        },
      })

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(mockEditorInstance.addCommand).toHaveBeenCalledWith(
        CTRL_CMD_SHIFT_N_KEYBINDING,
        expect.any(Function)
      )
      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
      expect(capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]).toBeUndefined()
    })

    it('re-registers Monaco shortcuts when shortcut settings change', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)
      expect(mockEditorInstance.addCommand.mock.calls.map(([keyCode]) => keyCode)).toEqual([
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_T_KEYBINDING,
      ])

      act(() => {
        useShortcutStore.setState({
          shortcuts: {
            ...DEFAULT_SHORTCUTS,
            'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
          },
        })
      })

      expect(mockEditorInstance.addCommand.mock.calls.map(([keyCode]) => keyCode)).toEqual([
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_T_KEYBINDING,
        F9_KEYBINDING,
        F12_KEYBINDING,
        CTRL_CMD_SHIFT_N_KEYBINDING,
      ])
      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
    })
  })

  describe('keybinding handlers', () => {
    it('F9 handler dispatches execute-query action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[F9_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[F9_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('execute-query')
      dispatchSpy.mockRestore()
    })

    it('F12 handler dispatches format-query action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[F12_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[F12_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('format-query')
      dispatchSpy.mockRestore()
    })

    it('CtrlCmd+T handler dispatches new-query-tab action through shortcut store', () => {
      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[CTRL_CMD_T_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('new-query-tab')
      dispatchSpy.mockRestore()
    })

    it('remapped shortcut handler dispatches new-query-tab through shortcut store', () => {
      useShortcutStore.setState({
        shortcuts: {
          ...DEFAULT_SHORTCUTS,
          'new-query-tab': { key: 'N', modifiers: ['ctrl', 'shift'] },
        },
      })

      const dispatchSpy = vi.spyOn(useShortcutStore.getState(), 'dispatchAction')

      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      expect(capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]).toBeDefined()
      capturedAddCommandHandlers[CTRL_CMD_SHIFT_N_KEYBINDING]()

      expect(dispatchSpy).toHaveBeenCalledWith('new-query-tab')
      dispatchSpy.mockRestore()
    })
  })

  describe('Find and Replace action', () => {
    it('binds Ctrl/Cmd+H and Ctrl/Cmd+Shift+R to the built-in find-replace widget', () => {
      render(<MonacoEditorWrapper tabId={TEST_TAB_ID} connectionId={TEST_CONNECTION_ID} />)

      const action = capturedActions['sqllumen.find-replace']
      expect(action.keybindings).toEqual(FIND_REPLACE_KEYBINDINGS)

      action.run(mockEditorInstance)
      expect(mockFindReplaceRun).toHaveBeenCalledExactlyOnceWith()
    })
  })
})
