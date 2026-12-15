import { create } from 'zustand'
import {
  listEffectiveSkills,
  previewAiInstructions,
  type EffectiveSkills,
  type InstructionsPreview,
} from '../lib/ai-instructions-commands'
import { logFrontend } from '../lib/app-log-commands'
import { toErrorMessage } from '../lib/error-message'

export interface ProfileInstructions {
  skills: EffectiveSkills
  preview: InstructionsPreview
}

export interface AiInstructionsStoreState {
  profiles: Record<string, ProfileInstructions>
}

export function initialAiInstructionsState(): AiInstructionsStoreState {
  return { profiles: {} }
}

export const useAiInstructionsStore = create<AiInstructionsStoreState>()(() =>
  initialAiInstructionsState()
)

export const NO_SKILLS: EffectiveSkills = { skills: [], overridden: [] }

export const NO_INSTRUCTIONS: InstructionsPreview = { entries: [], composed: null, tokens: 0 }

async function fetchProfileInstructions(profileId: string): Promise<ProfileInstructions> {
  const [skills, preview] = await Promise.all([
    listEffectiveSkills(profileId),
    previewAiInstructions(profileId),
  ])
  return { skills: skills, preview: preview }
}

export async function loadProfileInstructions(profileId: string): Promise<void> {
  try {
    const loaded = await fetchProfileInstructions(profileId)
    useAiInstructionsStore.setState((state) => ({
      profiles: { ...state.profiles, [profileId]: loaded },
    }))
  } catch (error) {
    logFrontend(
      'warn',
      `[ai-instructions] could not load instructions and skills: ${toErrorMessage(error)}`
    )
  }
}

export async function refreshLoadedProfiles(): Promise<void> {
  const profileIds = Object.keys(useAiInstructionsStore.getState().profiles)
  await Promise.all(profileIds.map(loadProfileInstructions))
}

export function resetAiInstructionsStore(): void {
  useAiInstructionsStore.setState(initialAiInstructionsState())
}
