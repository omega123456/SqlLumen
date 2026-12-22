import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ipc } from '../../ipc-mock'
import { SettingsDialog } from '../../../components/settings/SettingsDialog'
import { useSettingsStore, SETTINGS_DEFAULTS } from '../../../stores/settings-store'
import { useShortcutStore } from '../../../stores/shortcut-store'
import { useThemeStore } from '../../../stores/theme-store'
import { useUpdateStore } from '../../../stores/update-store'
import {
  draftInstructionsFor,
  resetAiInstructionsStore,
  useAiInstructionsStore,
  type InstructionOwner,
} from '../../../stores/ai-instructions-store'
import { STORED_INSTRUCTIONS } from '../../helpers/ai-instructions-fixtures'
import { resetSettingsStore } from '../../helpers/settings-test-utils'
import { checkboxIn } from '../../helpers/dom-test-utils'

const GLOBAL_OWNER: InstructionOwner = { scope: 'global', ownerId: null }
const DRAFT_INSTRUCTIONS = `${STORED_INSTRUCTIONS[0].content} Be brief.`

async function waitForSettingsHydrated() {
  await waitFor(() => {
    const state = useSettingsStore.getState()
    expect(state.settings).toEqual(SETTINGS_DEFAULTS)
    expect(state.isLoading).toBe(false)
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  ipc.override('get_all_settings', () => ({ ...SETTINGS_DEFAULTS }))
  resetSettingsStore({})
  resetAiInstructionsStore()
  useShortcutStore.getState().resetAllShortcuts()
  useThemeStore.setState({ theme: 'light', resolvedTheme: 'light', _previewSnapshot: null })
  useUpdateStore.setState({
    status: 'idle',
    availableVersion: null,
    downloadProgress: 0,
    errorMessage: null,
    restartPeriodicCheck: vi.fn().mockResolvedValue(undefined),
  })
  document.documentElement.classList.remove('dark')
})

describe('SettingsDialog', () => {
  it('renders nothing when isOpen is false', () => {
    render(<SettingsDialog isOpen={false} onClose={vi.fn()} />)
    expect(screen.queryByTestId('settings-dialog')).not.toBeInTheDocument()
  })

  it('renders the dialog with sidebar and content when open', async () => {
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()
    await waitFor(() => {
      expect(screen.getByTestId('settings-dialog')).toBeInTheDocument()
    })
    expect(screen.getByTestId('settings-sidebar')).toBeInTheDocument()
    expect(screen.getByTestId('settings-content')).toBeInTheDocument()
    expect(screen.getByTestId('settings-save')).toBeInTheDocument()
    expect(screen.getByTestId('settings-cancel')).toBeInTheDocument()
    expect(screen.getByTestId('settings-reset-section')).toBeInTheDocument()
  })

  it('shows General section by default', async () => {
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()
    expect(screen.getByTestId('settings-general')).toBeInTheDocument()
  })

  it('navigates between sections via sidebar', async () => {
    const user = userEvent.setup()
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()

    await user.click(screen.getByTestId('settings-nav-editor'))
    expect(screen.getByTestId('settings-editor')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-general')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('settings-nav-results'))
    expect(screen.getByTestId('settings-results')).toBeInTheDocument()

    await user.click(screen.getByTestId('settings-nav-logging'))
    await waitFor(() => {
      expect(screen.getByTestId('settings-logging')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('settings-nav-shortcuts'))
    expect(screen.getByTestId('settings-shortcuts')).toBeInTheDocument()

    await user.click(screen.getByTestId('settings-nav-updates'))
    expect(screen.getByTestId('settings-updates')).toBeInTheDocument()
  })

  it('keeps pending Assistant changes across AI pages and hides reset for immediate changes', async () => {
    const user = userEvent.setup()
    render(<SettingsDialog isOpen onClose={vi.fn()} />)
    await waitForSettingsHydrated()
    await user.click(screen.getByTestId('settings-nav-ai'))
    await user.click(checkboxIn('settings-ai-enabled'))
    await user.click(screen.getByRole('button', { name: 'Set up connection' }))
    await user.click(screen.getByRole('button', { name: 'Reset this page' }))
    await user.click(screen.getByTestId('settings-nav-ai-tools'))
    expect(await screen.findByTestId('settings-ai-mcp')).toBeVisible()
    expect(screen.queryByTestId('settings-reset-section')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('settings-nav-ai-memories'))
    expect(await screen.findByTestId('ai-memories-settings')).toBeVisible()
    expect(screen.queryByTestId('settings-reset-section')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('settings-nav-ai'))
    expect(checkboxIn('settings-ai-enabled')).toBeChecked()
  })

  it('Save button is disabled when not dirty', async () => {
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()
    await waitFor(() => {
      expect(screen.getByTestId('settings-save')).toBeInTheDocument()
    })
    expect(screen.getByTestId('settings-save')).toBeDisabled()
  })

  it('disables Save while a settings validation error exists, and save keeps the dialog open', async () => {
    const onClose = vi.fn()
    render(<SettingsDialog isOpen={true} onClose={onClose} />)
    await waitForSettingsHydrated()

    act(() => {
      useSettingsStore.setState({
        isDirty: true,
        pendingChanges: { 'results.maxRows': '5' },
        validationErrors: { 'results.maxRows': 'Enter a whole number from 1,000 to 1,000,000.' },
      })
    })
    expect(screen.getByTestId('settings-save')).toBeDisabled()

    act(() => {
      useSettingsStore.setState({ validationErrors: {} })
    })
    expect(screen.getByTestId('settings-save')).toBeEnabled()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('settings-save'))
    await waitFor(() =>
      expect(useSettingsStore.getState().validationErrors['results.maxRows']).toBeDefined()
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(ipc.payloads('set_setting')).toEqual([])
  })

  it('Cancel calls onClose when not dirty', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<SettingsDialog isOpen={true} onClose={onClose} />)
    await waitForSettingsHydrated()
    await waitFor(() => {
      expect(screen.getByTestId('settings-cancel')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('settings-cancel'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
  })

  it('Cancel shows confirm dialog when dirty', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(<SettingsDialog isOpen={true} onClose={onClose} />)
    await waitForSettingsHydrated()

    act(() => {
      useSettingsStore.setState({ isDirty: true, pendingChanges: { theme: 'dark' } })
    })

    await user.click(screen.getByTestId('settings-cancel'))
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    })
    expect(screen.getByText('Discard changes')).toBeInTheDocument()
  })

  it('Discard confirmation discards changes and closes', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(<SettingsDialog isOpen={true} onClose={onClose} />)
    await waitForSettingsHydrated()

    act(() => {
      useSettingsStore.setState({ isDirty: true, pendingChanges: { theme: 'dark' } })
    })

    await user.click(screen.getByTestId('settings-cancel'))
    await waitFor(() => {
      expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('confirm-confirm-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    expect(useSettingsStore.getState().isDirty).toBe(false)
  })

  it('keeps instruction drafts across pages and asks before closing with them, also after Save', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    ipc.override('list_ai_instructions', () => STORED_INSTRUCTIONS)
    render(<SettingsDialog isOpen onClose={onClose} />)
    await waitForSettingsHydrated()
    await user.click(screen.getByTestId('settings-nav-ai-instructions'))
    const globalText = () => screen.getByTestId('ai-instructions-text-global')
    await waitFor(() => expect(globalText()).toHaveValue(STORED_INSTRUCTIONS[0].content))
    await user.type(globalText(), ' Be brief.')

    await user.click(screen.getByTestId('settings-nav-editor'))
    await user.click(checkboxIn('settings-word-wrap'))
    await user.click(screen.getByTestId('settings-nav-ai-instructions'))
    expect(globalText()).toHaveValue(DRAFT_INSTRUCTIONS)

    await user.click(screen.getByTestId('settings-save'))
    const confirm = await screen.findByTestId('confirm-dialog')
    expect(confirm).toHaveTextContent('You have unsaved instructions.')
    await user.click(screen.getByTestId('confirm-cancel-button'))
    expect(globalText()).toHaveValue(DRAFT_INSTRUCTIONS)
    expect(ipc.payloads('set_setting')).toEqual([{ key: 'editor.wordWrap', value: 'true' }])

    await user.click(screen.getByTestId('settings-cancel'))
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByTestId('confirm-confirm-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith()
    const instructions = useAiInstructionsStore.getState()
    expect(draftInstructionsFor(instructions, GLOBAL_OWNER)).toBe(STORED_INSTRUCTIONS[0].content)
  })

  it('Reset Section resets the active section to defaults', async () => {
    const user = userEvent.setup()
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()

    await user.click(screen.getByTestId('settings-reset-section'))
    const state = useSettingsStore.getState()
    expect(state.pendingChanges['theme']).toBe('system')
    expect(state.pendingChanges['session.restore']).toBe('true')
  })

  it('loads settings on open', async () => {
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()
  })

  it('checkbox toggled on can be toggled off again (regression: stuck after toggling on)', async () => {
    const user = userEvent.setup()
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)
    await waitForSettingsHydrated()

    await user.click(screen.getByTestId('settings-nav-editor'))
    await waitFor(() => {
      expect(screen.getByTestId('settings-editor')).toBeInTheDocument()
    })

    const checkbox = checkboxIn('settings-word-wrap')
    expect(checkbox).not.toBeNull()
    expect(checkbox.checked).toBe(false)

    await user.click(checkbox)
    expect(checkbox.checked).toBe(true)

    await user.click(checkbox)
    expect(checkbox.checked).toBe(false)

    expect(useSettingsStore.getState().pendingChanges['editor.wordWrap']).toBe('false')
  })

  it('opens to the requested dialog section when launched programmatically', async () => {
    render(<SettingsDialog isOpen={true} onClose={vi.fn()} />)

    act(() => {
      useSettingsStore.setState({ dialogSection: 'updates' })
    })

    await waitForSettingsHydrated()
    await waitFor(() => {
      expect(screen.getByTestId('settings-updates')).toBeInTheDocument()
    })
    expect(useSettingsStore.getState().activeSection).toBe('updates')
  })

  it('saves changes, reloads shortcuts, and restarts periodic checks for interval updates', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const loadShortcutsSpy = vi.spyOn(useShortcutStore.getState(), 'loadShortcuts')
    const restartPeriodicCheck = vi.fn().mockResolvedValue(undefined)

    useUpdateStore.setState({
      status: 'idle',
      availableVersion: null,
      downloadProgress: 0,
      errorMessage: null,
      restartPeriodicCheck: restartPeriodicCheck,
    })

    render(<SettingsDialog isOpen={true} onClose={onClose} />)
    await waitForSettingsHydrated()

    act(() => {
      useSettingsStore.setState({
        isDirty: true,
        pendingChanges: {
          'updates.checkInterval': 'hourly',
          shortcuts: '{"run":"Ctrl+Enter"}',
        },
      })
    })

    await user.click(screen.getByTestId('settings-save'))

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledExactlyOnceWith()
    })
    expect(restartPeriodicCheck).toHaveBeenCalledExactlyOnceWith()
    expect(loadShortcutsSpy).toHaveBeenCalledWith('{"run":"Ctrl+Enter"}')
  })
})
