import { create } from 'zustand'
import {
  listAiInstructions,
  listEffectiveSkills,
  previewAiInstructions,
  saveAiInstructions,
  type AssistantScope,
  type EffectiveSkills,
  type InstructionsPreview,
  type StoredInstructions,
} from '../lib/ai-instructions-commands'
import { logFrontend } from '../lib/app-log-commands'
import { ownerKey, recordOwnerKey } from '../lib/assistant-owner-keys'
import { toErrorMessage } from '../lib/error-message'
import { withoutKey } from '../lib/record-utils'

export interface ProfileInstructions {
  skills: EffectiveSkills
  preview: InstructionsPreview
}

export interface InstructionOwner {
  scope: AssistantScope
  ownerId: string | null
}

export interface AiInstructionsStoreState {
  profiles: Record<string, ProfileInstructions>
  storedInstructions: Record<string, string>
  instructionDrafts: Record<string, string>
}

export function initialAiInstructionsState(): AiInstructionsStoreState {
  return { profiles: {}, storedInstructions: {}, instructionDrafts: {} }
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

function contentByOwner(rows: readonly StoredInstructions[]): Record<string, string> {
  return Object.fromEntries(rows.map((row) => [recordOwnerKey(row), row.content]))
}

export async function loadStoredInstructions(): Promise<void> {
  try {
    const rows = await listAiInstructions()
    useAiInstructionsStore.setState({ storedInstructions: contentByOwner(rows) })
  } catch (error) {
    logFrontend('error', `[ai-instructions] could not load instructions: ${toErrorMessage(error)}`)
  }
}

function keyOf(owner: InstructionOwner): string {
  return ownerKey(owner.scope, owner.ownerId)
}

export function draftInstructionsFor(
  { instructionDrafts, storedInstructions }: AiInstructionsStoreState,
  owner: InstructionOwner
): string {
  const key = keyOf(owner)
  return instructionDrafts[key] ?? storedInstructions[key] ?? ''
}

export function hasUnsavedInstructionsFor(
  state: AiInstructionsStoreState,
  owner: InstructionOwner
): boolean {
  const stored = state.storedInstructions[keyOf(owner)] ?? ''
  return draftInstructionsFor(state, owner) !== stored
}

export function hasUnsavedInstructions({
  instructionDrafts,
  storedInstructions,
}: AiInstructionsStoreState): boolean {
  return Object.entries(instructionDrafts).some(
    ([key, draft]) => draft !== (storedInstructions[key] ?? '')
  )
}

export function editInstructions(owner: InstructionOwner, text: string): void {
  useAiInstructionsStore.setState(({ instructionDrafts }) => ({
    instructionDrafts: { ...instructionDrafts, [keyOf(owner)]: text },
  }))
}

export function revertInstructions(owner: InstructionOwner): void {
  useAiInstructionsStore.setState(({ instructionDrafts }) => ({
    instructionDrafts: withoutKey(instructionDrafts, keyOf(owner)),
  }))
}

export function discardInstructionDrafts(): void {
  useAiInstructionsStore.setState({ instructionDrafts: {} })
}

export async function saveInstructions(owner: InstructionOwner): Promise<void> {
  const content = draftInstructionsFor(useAiInstructionsStore.getState(), owner)
  const rows = await saveAiInstructions({
    scope: owner.scope,
    ownerId: owner.ownerId,
    content: content,
  })
  const currentDraft = draftInstructionsFor(useAiInstructionsStore.getState(), owner)
  useAiInstructionsStore.setState({ storedInstructions: contentByOwner(rows) })
  if (currentDraft === content) revertInstructions(owner)
}

export function resetAiInstructionsStore(): void {
  useAiInstructionsStore.setState(initialAiInstructionsState())
}
