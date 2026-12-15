import { describe, expect, it, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  loadProfileInstructions,
  refreshLoadedProfiles,
  resetAiInstructionsStore,
  useAiInstructionsStore,
} from '../../stores/ai-instructions-store'
import { silenceConsole } from '../helpers/console-test-utils'
import {
  COMMERCE_PREVIEW,
  COMMERCE_SKILLS,
  SKILLS_PROFILE_ID,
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
})
