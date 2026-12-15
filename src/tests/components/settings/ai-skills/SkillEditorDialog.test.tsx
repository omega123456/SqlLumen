import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SkillEditorDialog } from '../../../../components/settings/ai-skills/SkillEditorDialog'
import { newSkillDraft } from '../../../../components/settings/ai-skills/skill-editor-model'
import { scopeTargets } from '../../../../components/settings/ai-instructions/scope-targets'
import {
  SKILL_BODY_CHARACTER_LIMIT,
  SKILL_BODY_WARNING_CHARACTERS,
} from '../../../../lib/ai-instructions-commands'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import {
  ALL_SKILLS,
  SKILLS_CONNECTIONS,
  SKILLS_GROUP,
  SKILLS_PROFILE_ID,
} from '../../../helpers/ai-instructions-fixtures'

const TARGETS = scopeTargets({
  connection: SKILLS_CONNECTIONS[0],
  groups: [SKILLS_GROUP],
  connections: SKILLS_CONNECTIONS,
})
const CONNECTION_TARGET = TARGETS[2]
const NEW_SKILL = {
  id: null,
  scope: 'connection',
  ownerId: SKILLS_PROFILE_ID,
  name: 'pii-mask',
  description: 'Mask personal data.',
  argumentHint: 'table',
  invocation: 'user',
  body: 'Replace emails.',
}

function renderEditor() {
  const handlers = { onClose: vi.fn(), onSaved: vi.fn() }
  render(
    <SkillEditorDialog
      request={{ editing: null, draft: newSkillDraft(CONNECTION_TARGET) }}
      targets={TARGETS}
      skills={ALL_SKILLS}
      connectionName="Commerce"
      {...handlers}
    />
  )
  return handlers
}

beforeEach(() => {
  silenceConsole()
})

describe('SkillEditorDialog', () => {
  it('explains invalid, built-in and duplicate names and when a skill overrides a broader one', async () => {
    const user = userEvent.setup()
    renderEditor()
    const name = screen.getByLabelText('Name')
    const save = screen.getByTestId('ai-skill-save')

    await user.type(name, 'Check Naming')
    expect(screen.getByText(/Use lowercase letters, digits and single hyphens/)).toBeInTheDocument()
    await user.clear(name)
    await user.type(name, 'remember')
    expect(screen.getByText('/remember is a built-in command')).toBeInTheDocument()
    await user.clear(name)
    await user.type(name, 'check-naming')
    expect(
      screen.getByText('A skill named /check-naming already exists in this scope')
    ).toBeInTheDocument()
    expect(save).toBeDisabled()

    await user.clear(name)
    await user.type(name, 'explain-slow-query')
    expect(
      screen.getByText('Overrides Production’s /explain-slow-query on Commerce.')
    ).toBeInTheDocument()
  })

  it('saves a complete skill and shows a save error inline', async () => {
    const user = userEvent.setup()
    const handlers = renderEditor()

    await user.type(screen.getByLabelText('Name'), NEW_SKILL.name)
    await user.type(screen.getByLabelText('Description'), NEW_SKILL.description)
    await user.click(screen.getByRole('radio', { name: /Only you/ }))
    await user.type(screen.getByLabelText(/Argument hint/), NEW_SKILL.argumentHint)
    await user.type(screen.getByLabelText('Instructions'), NEW_SKILL.body)
    expect(screen.getByRole('radio', { name: /Only you/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('ai-skill-dialog')).toHaveTextContent('19 / 1,024')
    await user.click(screen.getByTestId('ai-skill-save'))

    await waitFor(() => expect(handlers.onSaved.mock.calls).toEqual([[]]))
    expect(ipc.payloads('save_ai_skill')).toEqual([NEW_SKILL])

    ipc.override('save_ai_skill', () => {
      throw new Error('A skill named /pii-mask already exists in this scope')
    })
    await user.click(screen.getByTestId('ai-skill-save'))
    expect(
      await screen.findByText('A skill named /pii-mask already exists in this scope')
    ).toBeInTheDocument()
  })

  it('warns at 16,000 instruction characters and blocks saving past 20,000', () => {
    renderEditor()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: NEW_SKILL.name } })
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: NEW_SKILL.description },
    })
    const body = screen.getByLabelText('Instructions')

    fireEvent.change(body, { target: { value: 'a'.repeat(SKILL_BODY_WARNING_CHARACTERS) } })
    expect(screen.getByText(/16,000 \/ 20,000/)).toHaveAttribute('data-tone', 'warning')
    expect(screen.getByTestId('ai-skill-save')).not.toBeDisabled()

    fireEvent.change(body, { target: { value: 'a'.repeat(SKILL_BODY_CHARACTER_LIMIT + 1) } })
    expect(screen.getByText(/20,001 \/ 20,000/)).toHaveAttribute('data-tone', 'error')
    expect(screen.getByTestId('ai-skill-save')).toBeDisabled()
  })
})
