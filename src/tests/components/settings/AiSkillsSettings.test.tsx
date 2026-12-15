import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiSkillsSettings } from '../../../components/settings/AiSkillsSettings'
import { useConnectionStore } from '../../../stores/connection-store'
import { ipc, expectToast } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  ALL_SKILLS,
  COMMERCE_SKILLS,
  PII_SKILL,
  SKILLS_CONNECTIONS,
  SKILLS_GROUP,
} from '../../helpers/ai-instructions-fixtures'

function rowNames(scope: string): string[] {
  const card = screen.getByTestId(`ai-skills-${scope}`)
  return within(card)
    .queryAllByTestId(/^ai-skill-row-/)
    .map((row) => row.getAttribute('data-testid') ?? '')
}

beforeEach(() => {
  silenceConsole()
  act(() => {
    useConnectionStore.setState({
      savedConnections: SKILLS_CONNECTIONS,
      connectionGroups: [SKILLS_GROUP],
      activeConnections: {},
    })
  })
  ipc.override('list_ai_skills', () => ALL_SKILLS)
  ipc.override('list_effective_skills', () => COMMERCE_SKILLS)
})

describe('AiSkillsSettings', () => {
  it('lists skills per scope, marks overridden copies and deletes through the actions menu', async () => {
    const user = userEvent.setup()
    render(<AiSkillsSettings />)

    await waitFor(() =>
      expect(rowNames('global')).toEqual([
        'ai-skill-row-global-explain-slow-query',
        'ai-skill-row-global-pii-scan',
      ])
    )
    expect(rowNames('group')).toEqual(['ai-skill-row-group-explain-slow-query'])
    expect(rowNames('connection')).toEqual([
      'ai-skill-row-connection-check-naming',
      'ai-skill-row-connection-monthly-revenue',
    ])
    const overridden = screen.getByTestId('ai-skill-row-global-explain-slow-query')
    expect(overridden).toHaveAttribute('data-overridden', 'true')
    expect(overridden).toHaveTextContent('Overridden for Commerce by Group: Production')
    expect(screen.getByTestId('ai-skill-row-global-pii-scan')).toHaveTextContent(
      '/pii-scanOnly the assistantFind personal data.'
    )

    await user.click(screen.getByTestId('ai-skill-more-pii-scan'))
    await user.click(screen.getByTestId('ai-skill-delete-pii-scan'))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(ipc.calls('delete_ai_skill')).toEqual([{ id: PII_SKILL.id }]))

    ipc.override('delete_ai_skill', () => {
      throw new Error('locked')
    })
    await user.click(screen.getByTestId('ai-skill-more-pii-scan'))
    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('ai-skill-delete-pii-scan')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('ai-skill-more-pii-scan'))
    await user.click(screen.getByTestId('ai-skill-delete-pii-scan'))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await expectToast('error', 'Could not delete the skill')
  })

  it('opens the editor for a new skill in a chosen scope or for an existing skill', async () => {
    const user = userEvent.setup()
    render(<AiSkillsSettings />)
    await screen.findByTestId('ai-skill-row-group-explain-slow-query')

    await user.click(screen.getByTestId('ai-skill-new'))
    expect(screen.getByTestId('ai-skill-dialog')).toHaveTextContent('New skill')
    expect(screen.getByRole('combobox', { name: 'Applies to' })).toHaveTextContent(
      'Connection: Commerce'
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByTestId('ai-skill-add-group'))
    expect(screen.getByRole('combobox', { name: 'Applies to' })).toHaveTextContent(
      'Group: Production'
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    const row = screen.getByTestId('ai-skill-row-connection-check-naming')
    await user.click(within(row).getByRole('button', { name: 'Edit' }))
    expect(screen.getByTestId('ai-skill-dialog')).toHaveTextContent('Edit skill')
    expect(screen.getByLabelText('Name')).toHaveValue('check-naming')
  })
})
