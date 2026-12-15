import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SlashCommandDropdown } from '../../../components/ai-panel/SlashCommandDropdown'
import { matchSlashItems } from '../../../lib/slash-match'
import { slashMenuItems } from '../../../lib/slash-commands'
import { silenceConsole } from '../../helpers/console-test-utils'
import { COMMERCE_SKILLS } from '../../helpers/ai-instructions-fixtures'

const ITEMS = slashMenuItems(COMMERCE_SKILLS.skills)
const CONNECTION_LABEL = 'Commerce'
const SECOND_ROW = 1

interface RenderOptions {
  query: string
  highlightedIndex: number
}

function renderMenu({ query, highlightedIndex }: RenderOptions) {
  const handlers = { onSelect: vi.fn(), onHighlightChange: vi.fn(), onManageSkills: vi.fn() }
  render(
    <SlashCommandDropdown
      query={query}
      matches={matchSlashItems(ITEMS, query)}
      highlightedIndex={highlightedIndex}
      connectionLabel={CONNECTION_LABEL}
      {...handlers}
    />
  )
  return handlers
}

beforeEach(() => {
  silenceConsole()
})

describe('SlashCommandDropdown', () => {
  it('groups commands and skills, shows the active hint and scope, and reports picks', async () => {
    const user = userEvent.setup()
    const handlers = renderMenu({ query: '', highlightedIndex: SECOND_ROW })

    expect(
      within(screen.getByRole('group', { name: 'Commands' }))
        .getAllByRole('option')
        .map((option) => option.id)
    ).toEqual(['slash-cmd-remember'])
    expect(
      within(screen.getByRole('group', { name: 'Skills for Commerce' }))
        .getAllByRole('option')
        .map((option) => option.id)
    ).toEqual([
      'slash-cmd-check-naming',
      'slash-cmd-explain-slow-query',
      'slash-cmd-monthly-revenue',
    ])
    const active = screen.getByTestId('slash-command-item-check-naming')
    expect(active).toHaveAttribute('aria-selected', 'true')
    expect(active).toHaveTextContent('/check-namingtable or schema')
    expect(screen.getByTestId('slash-command-item-remember')).not.toHaveTextContent('note to save')
    expect(screen.getByTestId('slash-command-item-explain-slow-query')).toHaveTextContent(
      'Production'
    )

    const mouseDown = fireEvent.mouseDown(screen.getByTestId('slash-command-item-remember'))
    expect(mouseDown).toBe(false)
    await user.hover(screen.getByTestId('slash-command-item-remember'))
    await user.click(screen.getByTestId('slash-command-item-monthly-revenue'))
    await user.click(screen.getByTestId('slash-manage-skills'))

    expect(handlers.onHighlightChange).toHaveBeenCalledWith(0)
    expect(handlers.onSelect).toHaveBeenCalledExactlyOnceWith(ITEMS[3])
    expect(handlers.onManageSkills.mock.calls).toEqual([[expect.anything()]])
  })

  it('underlines the matched part of a name and announces when nothing matches', () => {
    renderMenu({ query: 'slow', highlightedIndex: 0 })
    expect(screen.getByText('slow').tagName).toBe('SPAN')
    expect(screen.queryByRole('group', { name: 'Commands' })).not.toBeInTheDocument()

    renderMenu({ query: 'zzz', highlightedIndex: 0 })
    expect(screen.getByRole('status')).toHaveTextContent(
      'No command or skill matches /zzzPress Enter to send it as a message.'
    )
  })
})
