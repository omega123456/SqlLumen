import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyResolvedTheme } from '../../../../lib/theme-tokens'
import {
  capturedCallbacks,
  mockDefineTheme,
  mockFocus,
  mockSetTheme,
  renderEditor,
  setUpJsonCellEditorTest,
  tearDownJsonCellEditorTest,
} from './test-helpers'

describe('JsonCellEditor', () => {
  beforeEach(() => {
    setUpJsonCellEditorTest()
  })

  afterEach(() => {
    tearDownJsonCellEditorTest()
  })

  it('pretty-prints the initial value and registers Monaco themes on mount', async () => {
    renderEditor()

    expect(screen.getByTestId('json-monaco')).toHaveValue('{\n  "alpha": 1\n}')
    expect(mockDefineTheme.mock.calls.map(([themeName]) => themeName)).toEqual([
      'precision-studio-dark',
      'precision-studio-light',
    ])
    expect(mockSetTheme).toHaveBeenCalledWith('precision-studio-light')
    expect(mockFocus).toHaveBeenCalled()
  })

  it('honors the typing activation seed for initial input', () => {
    renderEditor({
      row: { payload: '{"alpha":1}' },
      initialInputValue: '{',
      selectAllOnFocus: false,
    })

    expect(screen.getByTestId('json-monaco')).toHaveValue('{')
  })

  it('updates the Monaco theme when the document theme class changes', async () => {
    renderEditor()

    await act(async () => {
      applyResolvedTheme('dark')
      capturedCallbacks.mutationObserverCallback?.([], {} as MutationObserver)
    })

    await waitFor(() => {
      expect(mockSetTheme).toHaveBeenCalledWith('precision-studio-dark')
    })
  })
})
