import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetMockInstructions } from '../../../lib/playwright-ipc-mock/mock-assistant-instructions'
import type { SessionSnapshot } from '../../../lib/ai-commands'
import type {
  AiSkill,
  EffectiveSkills,
  InstructionsPreview,
  StoredInstructions,
} from '../../../lib/ai-instructions-commands'
import { PLAYWRIGHT_MOCK_CONNECTION_ID } from '../../playwright-fixtures/connections'
import { clearPlaywrightMockState, invokeMock } from './test-helpers'
import {
  MOCK_DELETED_SKILL_ID,
  MOCK_EFFECTIVE_SKILL_NAMES,
  MOCK_GLOBAL_PREVIEW,
  MOCK_GLOBAL_TEXT,
  MOCK_REMAINING_SKILL_IDS,
  MOCK_OVERRIDDEN,
  MOCK_PREVIEW,
  MOCK_SAVED_SKILL,
  MOCK_SKILL_QUESTION,
} from './playwright-ipc-mock.fixtures'

const SESSION_CONNECTION_ID = 'conn-skills'

afterEach(() => {
  clearPlaywrightMockState()
  resetMockInstructions()
  vi.useRealTimers()
})

function effectiveNames(skills: EffectiveSkills) {
  return skills.skills.map((entry) => `${entry.skill.scope}:${entry.skill.name}`)
}

describe('playwright mock instructions and skills', () => {
  it('composes instructions, resolves effective skills and applies saves and deletes', () => {
    const connection = { connectionId: PLAYWRIGHT_MOCK_CONNECTION_ID }
    expect(invokeMock<InstructionsPreview>('preview_ai_instructions', connection)).toEqual(
      MOCK_PREVIEW
    )
    const effective = invokeMock<EffectiveSkills>('list_effective_skills', connection)
    expect(effectiveNames(effective)).toEqual(MOCK_EFFECTIVE_SKILL_NAMES)
    expect(effective.overridden).toEqual(MOCK_OVERRIDDEN)

    const cleared = invokeMock<StoredInstructions[]>('save_ai_instructions', {
      payload: { scope: 'global', ownerId: null, content: '  ' },
    })
    expect(cleared.map((row) => row.scope)).toEqual(['connection'])
    expect(invokeMock<StoredInstructions[]>('list_ai_instructions')).toEqual(cleared)
    invokeMock('save_ai_instructions', {
      payload: { scope: 'global', ownerId: null, content: MOCK_GLOBAL_TEXT },
    })
    expect(
      invokeMock<InstructionsPreview>('preview_ai_instructions', { connectionId: 'unknown' })
    ).toEqual(MOCK_GLOBAL_PREVIEW)

    const saved = invokeMock<AiSkill>('save_ai_skill', { payload: MOCK_SAVED_SKILL })
    invokeMock('delete_ai_skill', { id: MOCK_DELETED_SKILL_ID })
    expect(invokeMock<AiSkill[]>('list_ai_skills').map((skill) => skill.id)).toEqual([
      ...MOCK_REMAINING_SKILL_IDS,
      saved.id,
    ])
    expect(
      invokeMock<InstructionsPreview>('preview_ai_instructions', { connectionId: 'unknown' })
        .entries
    ).toEqual(MOCK_GLOBAL_PREVIEW.entries)
  })

  it('starts a turn with a user-run skill and rejects unknown skills', () => {
    vi.useFakeTimers()
    const snapshot = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
      connectionId: SESSION_CONNECTION_ID,
    })
    const created = invokeMock<SessionSnapshot>('assistant_create_chat', {
      payload: { session: snapshot.session, title: null },
    })
    const chat = created.chats[0].chat
    const request = { session: snapshot.session, chat: chat, question: '', attachment: null }

    expect(() =>
      invokeMock('assistant_send_turn', { payload: { ...request, skill: 'missing' } })
    ).toThrow('No skill named /missing for this connection')
    invokeMock('assistant_send_turn', { payload: { ...request, skill: 'check-naming' } })
    vi.runAllTimers()

    const after = invokeMock<SessionSnapshot>('assistant_session_snapshot', {
      connectionId: SESSION_CONNECTION_ID,
    })
    expect(after.chats[0].title).toBe(MOCK_SKILL_QUESTION)
    expect(after.chats[0].transcript.exchanges[0].skill?.name).toBe('check-naming')
  })
})
