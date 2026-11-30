import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShortcutsSettings } from '../../../components/settings/ShortcutsSettings'
import { useShortcutStore, DEFAULT_SHORTCUTS } from '../../../stores/shortcut-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { requireDefined } from '../../helpers/assertion-utils'

type PendingShortcuts = Record<string, { key: string; modifiers: string[] }>

function parsePendingShortcuts(): PendingShortcuts {
  const raw = requireDefined(useSettingsStore.getState().pendingChanges.shortcuts, 'shortcuts')
  return JSON.parse(raw) as PendingShortcuts
}

beforeEach(() => {
  vi.clearAllMocks()
  useShortcutStore.getState().resetAllShortcuts()
  useShortcutStore.setState({
    recordingActionId: null,
    conflictActionId: null,
    _pendingBinding: null,
    _pendingActionId: null,
  })
  useSettingsStore.setState({ pendingChanges: {} })
})

describe('ShortcutsSettings', () => {
  it('renders the shortcut table with all action rows', () => {
    render(<ShortcutsSettings />)
    expect(screen.getByTestId('settings-shortcuts')).toBeInTheDocument()
    expect(screen.getByText('Keyboard shortcuts')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-execute-query')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-execute-all')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-format-query')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-command-palette')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-save-file')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-open-file')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-new-query-tab')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-close-tab')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-settings')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-row-reveal-in-object-browser')).toHaveTextContent(
      'Reveal in object browser'
    )
  })

  it('displays default key bindings as KeyCapBadges', () => {
    render(<ShortcutsSettings />)
    const recordBtn = screen.getByTestId('shortcut-record-execute-query')
    expect(recordBtn).toBeInTheDocument()
    expect(recordBtn.textContent).toContain('F9')
    expect(screen.getByTestId('shortcut-record-command-palette').textContent).toContain('F2')
  })

  it('starts recording mode on shortcut button click', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-execute-query'))
    expect(screen.getByTestId('shortcut-recording-execute-query')).toBeInTheDocument()
    expect(screen.getByText('Press keys...')).toBeInTheDocument()
  })

  it('cancels recording when Escape is pressed', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-execute-query'))
    expect(screen.getByTestId('shortcut-recording-execute-query')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByTestId('shortcut-recording-execute-query')).not.toBeInTheDocument()
    })
  })

  it('finishes recording with a new key binding', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-execute-query'))
    expect(screen.getByTestId('shortcut-recording-execute-query')).toBeInTheDocument()

    await user.keyboard('{F5}')

    await waitFor(() => {
      expect(screen.queryByTestId('shortcut-recording-execute-query')).not.toBeInTheDocument()
    })

    const recordBtn = screen.getByTestId('shortcut-record-execute-query')
    expect(recordBtn.textContent).toContain('F5')

    const parsed = parsePendingShortcuts()
    expect(parsed['execute-query'].key).toBe('F5')
    expect(parsed['execute-query'].modifiers).toEqual([])

    expect(useShortcutStore.getState().shortcuts['execute-query'].key).toBe('F9')
  })

  it('shows conflict indicator when new binding conflicts with existing', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-save-file'))
    expect(screen.getByTestId('shortcut-recording-save-file')).toBeInTheDocument()

    await user.keyboard('{F9}')

    await waitFor(() => {
      expect(screen.getByText('Conflict!')).toBeInTheDocument()
    })
  })

  it('reassigns a conflicting shortcut and resets the previous action to its default', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-save-file'))
    await user.keyboard('{F9}')

    await waitFor(() => {
      expect(screen.getByTestId('shortcut-resolve-execute-query')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('shortcut-resolve-execute-query'))

    await waitFor(() => {
      expect(screen.queryByText('Conflict!')).not.toBeInTheDocument()
    })

    expect(screen.getByTestId('shortcut-record-save-file').textContent).toContain('F9')
    expect(screen.getByTestId('shortcut-record-execute-query').textContent).toContain('F9')

    const pending = parsePendingShortcuts()
    expect(pending['save-file']).toEqual({ key: 'F9', modifiers: [] })
    expect(pending['execute-query']).toEqual(DEFAULT_SHORTCUTS['execute-query'])
  })

  it('resets a modified shortcut back to default', async () => {
    const user = userEvent.setup()
    const modifiedShortcuts: PendingShortcuts = {
      ...DEFAULT_SHORTCUTS,
      'execute-query': { key: 'F5', modifiers: [] },
    }
    useSettingsStore.setState({
      pendingChanges: { shortcuts: JSON.stringify(modifiedShortcuts) },
    })

    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-reset-execute-query'))

    expect(screen.queryByTestId('shortcut-reset-execute-query')).not.toBeInTheDocument()
    expect(screen.getByTestId('shortcut-record-execute-query').textContent).toContain('F9')

    const pending = parsePendingShortcuts()
    expect(pending['execute-query']).toEqual(DEFAULT_SHORTCUTS['execute-query'])
  })

  it('loads pending shortcuts safely when pending JSON is invalid', () => {
    useSettingsStore.setState({
      pendingChanges: { shortcuts: '{invalid json' },
    })

    render(<ShortcutsSettings />)

    expect(screen.getByTestId('shortcut-record-execute-query').textContent).toContain('F9')
  })

  it('ignores modifier-only key presses while recording', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-execute-query'))
    await user.keyboard('{Control>}')

    expect(screen.getByTestId('shortcut-recording-execute-query')).toBeInTheDocument()

    await user.keyboard('{/Control}')
    await user.keyboard('{Shift>}')

    expect(screen.getByTestId('shortcut-recording-execute-query')).toBeInTheDocument()
  })

  it('records ctrl and shift modifiers in a new binding', async () => {
    const user = userEvent.setup()
    render(<ShortcutsSettings />)

    await user.click(screen.getByTestId('shortcut-record-execute-query'))
    await user.keyboard('{Control>}{Shift>}x{/Shift}{/Control}')

    await waitFor(() => {
      expect(screen.queryByTestId('shortcut-recording-execute-query')).not.toBeInTheDocument()
    })

    const pending = parsePendingShortcuts()
    expect(pending['execute-query']).toEqual({ key: 'x', modifiers: ['ctrl', 'shift'] })
  })

  it('shows reset button when a shortcut is modified', async () => {
    const modifiedShortcuts: PendingShortcuts = {
      ...DEFAULT_SHORTCUTS,
      'execute-query': { key: 'F5', modifiers: [] },
    }
    useSettingsStore.setState({
      pendingChanges: { shortcuts: JSON.stringify(modifiedShortcuts) },
    })

    render(<ShortcutsSettings />)
    expect(screen.getByTestId('shortcut-reset-execute-query')).toBeInTheDocument()
    expect(screen.getByTestId('shortcut-reset-execute-query')).toHaveTextContent('Reset')
  })
})
