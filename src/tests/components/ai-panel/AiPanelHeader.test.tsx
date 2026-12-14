import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Sparkle } from '@phosphor-icons/react'
import { AiPanelHeader } from '../../../components/ai-panel/AiPanelHeader'
import { useSettingsStore } from '../../../stores/settings-store'
import { resetSettingsStore } from '../../helpers/settings-test-utils'

beforeEach(() => {
  vi.clearAllMocks()
  resetSettingsStore({})
})

describe('AiPanelHeader', () => {
  it('renders the title, settings button and close button and invokes callbacks', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <AiPanelHeader
        icon={<Sparkle size={16} />}
        title="AI assistant · Commerce"
        closeLabel="Close AI assistant"
        onClose={onClose}
      />
    )

    expect(screen.getByTestId('ai-panel-header')).toHaveTextContent('AI assistant · Commerce')

    await user.click(screen.getByTestId('ai-settings-button'))
    expect(useSettingsStore.getState().isDialogOpen).toBe(true)
    expect(useSettingsStore.getState().dialogSection).toBe('ai')

    await user.click(screen.getByTestId('ai-close-button'))
    expect(onClose).toHaveBeenCalledExactlyOnceWith(expect.anything())
  })
})
