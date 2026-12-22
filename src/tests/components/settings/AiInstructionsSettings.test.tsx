import { describe, it, expect, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AiInstructionsSettings } from '../../../components/settings/AiInstructionsSettings'
import { resetAiInstructionsStore } from '../../../stores/ai-instructions-store'
import { useConnectionStore } from '../../../stores/connection-store'
import { ipc, expectToast } from '../../ipc-mock'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  COMMERCE_PREVIEW,
  SKILLS_CONNECTIONS,
  SKILLS_GROUP,
  SKILLS_GROUP_ID,
  STORED_INSTRUCTIONS,
} from '../../helpers/ai-instructions-fixtures'

const WARNING_LENGTH = 6_400
const OVER_LIMIT_LENGTH = 8_001
const GROUP_TEXT = 'Never write without a WHERE.'

function seedConnections(): void {
  act(() => {
    useConnectionStore.setState({
      savedConnections: SKILLS_CONNECTIONS,
      connectionGroups: [SKILLS_GROUP],
      activeConnections: {},
    })
  })
}

function cardScopes(): string[] {
  return screen
    .getAllByTestId(/^ai-instructions-(global|group|connection)$/)
    .map((card) => card.getAttribute('data-testid') ?? '')
}

beforeEach(() => {
  silenceConsole()
  resetAiInstructionsStore()
  seedConnections()
  ipc.override('list_ai_instructions', () => STORED_INSTRUCTIONS)
  ipc.override('preview_ai_instructions', () => COMMERCE_PREVIEW)
})

describe('AiInstructionsSettings', () => {
  it('shows a card per applying scope with the saved text and what the assistant receives', async () => {
    const user = userEvent.setup()
    render(<AiInstructionsSettings />)

    await waitFor(() =>
      expect(screen.getByTestId('ai-instructions-text-global')).toHaveValue(
        STORED_INSTRUCTIONS[0].content
      )
    )
    expect(cardScopes()).toEqual([
      'ai-instructions-global',
      'ai-instructions-group',
      'ai-instructions-connection',
    ])
    expect(screen.getByTestId('ai-instructions-group')).toHaveTextContent(
      'ProductionGroup · 1 connectionSaved'
    )
    expect(await screen.findByTestId('ai-instructions-composed')).toHaveTextContent(
      '[Connection: Commerce]'
    )
    expect(screen.getByTestId('ai-instructions-preview')).toHaveTextContent('≈ 52 tokens')

    await user.click(screen.getByTestId('settings-ai-instructions-connection'))
    await user.click(screen.getByRole('option', { name: /Analytics/ }))
    expect(cardScopes()).toEqual(['ai-instructions-global', 'ai-instructions-connection'])
  })

  it('tracks unsaved edits, warns near the limit, reverts on Escape and saves a scope', async () => {
    const user = userEvent.setup()
    ipc.override('save_ai_instructions', () => STORED_INSTRUCTIONS)
    render(<AiInstructionsSettings />)
    await waitFor(() =>
      expect(screen.getByTestId('ai-instructions-text-global')).toHaveValue(
        STORED_INSTRUCTIONS[0].content
      )
    )
    const group = screen.getByTestId('ai-instructions-text-group')
    const card = screen.getByTestId('ai-instructions-group')

    fireEvent.change(group, { target: { value: 'w'.repeat(WARNING_LENGTH) } })
    expect(within(card).getByText(/6,400 \/ 8,000/)).toHaveAttribute('data-tone', 'warning')
    fireEvent.change(group, { target: { value: 'w'.repeat(OVER_LIMIT_LENGTH) } })
    expect(screen.getByTestId('ai-instructions-save-group')).toBeDisabled()
    await user.type(group, '{Escape}')
    expect(group).toHaveValue('')
    expect(card).toHaveTextContent('Saved')

    await user.type(group, GROUP_TEXT)
    expect(card).toHaveTextContent('Unsaved changes')
    await user.click(screen.getByTestId('ai-instructions-save-group'))
    await waitFor(() =>
      expect(ipc.payloads('save_ai_instructions')).toEqual([
        { scope: 'group', ownerId: SKILLS_GROUP_ID, content: GROUP_TEXT },
      ])
    )

    ipc.override('save_ai_instructions', () => {
      throw new Error('disk full')
    })
    await user.type(screen.getByTestId('ai-instructions-text-connection'), '!')
    await user.click(screen.getByTestId('ai-instructions-save-connection'))
    await expectToast('error', 'Could not save the instructions')
    await user.click(within(screen.getByTestId('ai-instructions-connection')).getByText('Revert'))
    expect(screen.getByTestId('ai-instructions-text-connection')).toHaveValue(
      STORED_INSTRUCTIONS[1].content
    )
  })
})
