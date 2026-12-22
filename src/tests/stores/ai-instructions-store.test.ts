import { describe, expect, it, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  draftInstructionsFor,
  editInstructions,
  hasUnsavedInstructions,
  loadProfileInstructions,
  refreshLoadedProfiles,
  resetAiInstructionsStore,
  saveInstructions,
  useAiInstructionsStore,
} from '../../stores/ai-instructions-store'
import { silenceConsole } from '../helpers/console-test-utils'
import {
  COMMERCE_PREVIEW,
  COMMERCE_SKILLS,
  SKILLS_PROFILE_ID,
  STORED_INSTRUCTIONS,
} from '../helpers/ai-instructions-fixtures'

const LOAD_FAILURE = '[ai-instructions] could not load instructions and skills: offline'

beforeEach(() => {
  silenceConsole()
  resetAiInstructionsStore()
})

describe('ai-instructions-store', () => {
  it('loads a profile, refreshes loaded profiles and keeps them when a load fails', async () => {
    ipc.override('list_effective_skills', () => COMMERCE_SKILLS)
    ipc.override('preview_ai_instructions', () => COMMERCE_PREVIEW)

    await loadProfileInstructions(SKILLS_PROFILE_ID)
    const loaded = { [SKILLS_PROFILE_ID]: { skills: COMMERCE_SKILLS, preview: COMMERCE_PREVIEW } }
    expect(useAiInstructionsStore.getState().profiles).toEqual(loaded)

    ipc.override('preview_ai_instructions', () => {
      throw new Error('offline')
    })
    await refreshLoadedProfiles()

    expect(useAiInstructionsStore.getState().profiles).toEqual(loaded)
    expect(ipc.payloads('log_frontend')).toEqual([
      expect.objectContaining({ level: 'warn', message: LOAD_FAILURE }),
    ])
  })

  it('keeps text typed while a save is running as an unsaved draft', async () => {
    const owner = { scope: 'global', ownerId: null } as const
    ipc.override('save_ai_instructions', () => {
      editInstructions(owner, 'Typed during the save.')
      return STORED_INSTRUCTIONS
    })
    editInstructions(owner, STORED_INSTRUCTIONS[0].content)

    await saveInstructions(owner)

    const state = useAiInstructionsStore.getState()
    expect(draftInstructionsFor(state, owner)).toBe('Typed during the save.')
    expect(hasUnsavedInstructions(state)).toBe(true)
  })
})
