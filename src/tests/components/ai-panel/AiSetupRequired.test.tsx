import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiSetupRequired } from '../../../components/ai-panel/AiSetupRequired'
import { useSettingsStore } from '../../../stores/settings-store'
import { silenceConsole } from '../../helpers/console-test-utils'
import { resetSettingsStore } from '../../helpers/settings-test-utils'

beforeEach(() => {
  silenceConsole('error')
  vi.clearAllMocks()
  resetSettingsStore({})
})

describe('AiSetupRequired', () => {
  it('explains native tool-calling model requirements and opens AI settings', async () => {
    const user = userEvent.setup()
    render(<AiSetupRequired />)

    expect(screen.getByTestId('ai-setup-required')).toBeInTheDocument()
    expect(screen.getByText('Choose a chat model')).toBeInTheDocument()
    expect(
      screen.getByText(
        'The assistant needs an OpenAI-compatible endpoint and a chat model with native tool calling. Embeddings are optional.'
      )
    ).toBeInTheDocument()

    const button = screen.getByRole('button', { name: 'Open AI settings' })
    await user.tab()
    expect(button).toHaveFocus()

    await user.click(button)
    expect(useSettingsStore.getState().isDialogOpen).toBe(true)
    expect(useSettingsStore.getState().dialogSection).toBe('ai')
  })
})
