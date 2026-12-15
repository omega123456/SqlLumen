import { useCallback, useEffect, useMemo, type RefObject } from 'react'
import { useConnectionStore } from '../../../stores/connection-store'
import {
  NO_INSTRUCTIONS,
  NO_SKILLS,
  loadProfileInstructions,
  useAiInstructionsStore,
  type ProfileInstructions,
} from '../../../stores/ai-instructions-store'
import {
  setDraft,
  useAssistantStore,
  type ComposerCommand,
} from '../../../stores/ai-store/sessions'
import {
  clearComposerCommand,
  setComposerCommand,
} from '../../../stores/ai-store/composer-commands'
import { slashMenuItems, type SlashMenuItem } from '../../../lib/slash-commands'

const EMPTY_PROFILE: ProfileInstructions = { skills: NO_SKILLS, preview: NO_INSTRUCTIONS }

export function useConnectionProfileId(connectionId: string): string | null {
  return useConnectionStore((state) => state.activeConnections[connectionId]?.profile.id ?? null)
}

export function useProfileInstructions(connectionId: string): ProfileInstructions {
  const profileId = useConnectionProfileId(connectionId)
  useEffect(() => {
    if (profileId) void loadProfileInstructions(profileId)
  }, [profileId])
  return useAiInstructionsStore((state) =>
    profileId ? (state.profiles[profileId] ?? EMPTY_PROFILE) : EMPTY_PROFILE
  )
}

export function useComposerSlashItems(connectionId: string): SlashMenuItem[] {
  const { skills } = useProfileInstructions(connectionId)
  return useMemo(() => slashMenuItems(skills.skills), [skills])
}

export interface ComposerCommandState {
  command: ComposerCommand | null
  pick: (item: SlashMenuItem) => void
  clear: () => void
}

export function useComposerCommand(
  connectionId: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>
): ComposerCommandState {
  const command = useAssistantStore((state) => state.composerCommands[connectionId] ?? null)
  const pick = useCallback(
    (item: SlashMenuItem) => {
      setComposerCommand(connectionId, item)
      setDraft(connectionId, '')
      requestAnimationFrame(() => textareaRef.current?.focus())
    },
    [connectionId, textareaRef]
  )
  const clear = useCallback(() => clearComposerCommand(connectionId), [connectionId])
  return { command: command, pick: pick, clear: clear }
}
