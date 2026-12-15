import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  InstructionsButton,
  InstructionsPopover,
} from '../../../components/ai-panel/ComposerInstructions'
import { useSettingsStore } from '../../../stores/settings-store'
import { NO_SKILLS } from '../../../stores/ai-instructions-store'
import { resetSettingsStore, settingsWith } from '../../helpers/settings-test-utils'
import { COMMERCE_PREVIEW, COMMERCE_SKILLS } from '../../helpers/ai-instructions-fixtures'

const OVERRIDE_NOTE =
  '/explain-slow-query comes from Production and overrides the Global one. Edits apply from your next message.'
const PLAIN_NOTE = 'Edits apply from your next message.'
const SKILL_CHIPS = '/check-naming/explain-slow-query/monthly-revenue/pii-scan'

beforeEach(() => {
  resetSettingsStore(settingsWith({}))
})

describe('ComposerInstructions', () => {
  it('shows the scope count, hides without instructions and toggles the popover', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const { rerender } = render(
      <InstructionsButton scopeCount={0} open={false} onToggle={onToggle} />
    )
    expect(screen.queryByTestId('ai-instructions-button')).not.toBeInTheDocument()

    rerender(<InstructionsButton scopeCount={2} open onToggle={onToggle} />)
    const button = screen.getByTestId('ai-instructions-button')
    expect(button).toHaveTextContent('2')
    expect(button).toHaveAttribute('aria-expanded', 'true')
    await user.click(button)
    expect(onToggle.mock.calls).toEqual([[]])
  })

  it('lists instructions and skills, explains overrides and opens the settings pages', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { rerender } = render(
      <InstructionsPopover
        instructions={{ preview: COMMERCE_PREVIEW, skills: COMMERCE_SKILLS }}
        onClose={onClose}
      />
    )
    const popover = screen.getByTestId('ai-instructions-popover')
    expect(popover).toHaveTextContent('≈ 52 tokens · every message')
    expect(popover).toHaveTextContent('Connection: CommerceMoney columns are integers in pence.')
    expect(popover).toHaveTextContent(`4 available · loaded only when used${SKILL_CHIPS}`)
    expect(popover).toHaveTextContent(OVERRIDE_NOTE)

    await user.click(screen.getByRole('button', { name: 'Edit instructions' }))
    expect(useSettingsStore.getState().dialogSection).toBe('ai-instructions')
    await user.click(screen.getByRole('button', { name: 'Manage skills' }))
    expect(useSettingsStore.getState().dialogSection).toBe('ai-skills')
    expect(onClose.mock.calls).toEqual([[], []])

    rerender(
      <InstructionsPopover
        instructions={{ preview: COMMERCE_PREVIEW, skills: NO_SKILLS }}
        onClose={onClose}
      />
    )
    expect(screen.getByTestId('ai-instructions-popover')).toHaveTextContent(
      `0 available · loaded only when used${PLAIN_NOTE}`
    )
  })
})
