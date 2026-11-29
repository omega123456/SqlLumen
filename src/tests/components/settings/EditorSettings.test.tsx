import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EditorSettings } from '../../../components/settings/EditorSettings'
import { useSettingsStore } from '../../../stores/settings-store'
import { checkboxIn } from '../../helpers/dom-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'

const DEFAULT_FONT_SIZE = 14
const PENDING_FONT_SIZE = 18

describe('EditorSettings', () => {
  beforeEach(() => {
    resetSettingsStore()
    useSettingsStore.setState({ activeSection: 'editor' })
  })

  it('renders the editor settings defaults', () => {
    render(<EditorSettings />)

    expect(screen.getByTestId('settings-editor')).toBeInTheDocument()
    expect(screen.getByTestId('settings-font-family-dropdown')).toHaveTextContent('JetBrains Mono')
    expect(screen.getByTestId('settings-font-size')).toHaveValue(DEFAULT_FONT_SIZE)
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '1.6')
    expect(checkboxIn('settings-word-wrap')).not.toBeChecked()
    expect(checkboxIn('settings-minimap')).not.toBeChecked()
    expect(checkboxIn('settings-line-numbers')).toBeChecked()
    expect(checkboxIn('settings-autocomplete-backticks')).not.toBeChecked()
  })

  it('uses pending values when present', () => {
    useSettingsStore.setState({
      pendingChanges: {
        'editor.fontFamily': 'Fira Code',
        'editor.fontSize': String(PENDING_FONT_SIZE),
        'editor.lineHeight': '2.1',
        'editor.wordWrap': 'true',
        'editor.minimap': 'true',
        'editor.lineNumbers': 'false',
        'editor.autocompleteBackticks': 'true',
      },
      isDirty: true,
    })

    render(<EditorSettings />)

    expect(screen.getByTestId('settings-font-family-dropdown')).toHaveTextContent('Fira Code')
    expect(screen.getByTestId('settings-font-size')).toHaveValue(PENDING_FONT_SIZE)
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '2.1')
    expect(checkboxIn('settings-word-wrap')).toBeChecked()
    expect(checkboxIn('settings-minimap')).toBeChecked()
    expect(checkboxIn('settings-line-numbers')).not.toBeChecked()
    expect(checkboxIn('settings-autocomplete-backticks')).toBeChecked()
  })

  it('updates font family, font size, and line height', async () => {
    const user = userEvent.setup()
    render(<EditorSettings />)

    await user.click(screen.getByTestId('settings-font-family-dropdown'))
    await user.click(screen.getByTestId('settings-font-family-dropdown-option-Fira Code'))

    const fontSize = screen.getByTestId<HTMLInputElement>('settings-font-size')
    await user.clear(fontSize)
    await user.type(fontSize, '16')

    fireEvent.change(screen.getByRole('slider'), { target: { value: '2.2' } })

    expect(useSettingsStore.getState().pendingChanges['editor.fontFamily']).toBe('Fira Code')
    expect(useSettingsStore.getState().pendingChanges['editor.fontSize']).toBe('16')
    expect(useSettingsStore.getState().pendingChanges['editor.lineHeight']).toBe('2.2')
  })

  it('updates editor behavior toggles', async () => {
    const user = userEvent.setup()
    render(<EditorSettings />)

    await user.click(checkboxIn('settings-word-wrap'))
    await user.click(checkboxIn('settings-minimap'))
    await user.click(checkboxIn('settings-line-numbers'))
    await user.click(checkboxIn('settings-autocomplete-backticks'))

    expect(useSettingsStore.getState().pendingChanges['editor.wordWrap']).toBe('true')
    expect(useSettingsStore.getState().pendingChanges['editor.minimap']).toBe('true')
    expect(useSettingsStore.getState().pendingChanges['editor.lineNumbers']).toBe('false')
    expect(useSettingsStore.getState().pendingChanges['editor.autocompleteBackticks']).toBe('true')
  })
})
