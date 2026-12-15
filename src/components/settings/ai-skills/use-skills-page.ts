import { useCallback, useEffect, useState } from 'react'
import {
  deleteAiSkill,
  listAiSkills,
  listEffectiveSkills,
  type AiSkill,
  type EffectiveSkills,
} from '../../../lib/ai-instructions-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { toErrorMessage } from '../../../lib/error-message'
import { NO_SKILLS, refreshLoadedProfiles } from '../../../stores/ai-instructions-store'
import { showErrorToast } from '../../../stores/toast-store'

export interface SkillsData {
  skills: AiSkill[]
  effective: EffectiveSkills
}

const EMPTY_SKILLS: SkillsData = { skills: [], effective: NO_SKILLS }

async function fetchSkills(connectionId: string | null): Promise<SkillsData> {
  const effective = connectionId ? listEffectiveSkills(connectionId) : Promise.resolve(NO_SKILLS)
  const [skills, resolved] = await Promise.all([listAiSkills(), effective])
  return { skills: skills, effective: resolved }
}

function logLoadFailure(error: unknown): void {
  logFrontend('error', `[AiSkillsSettings] load failed: ${toErrorMessage(error)}`)
}

export interface SkillsPage {
  data: SkillsData
  reload: () => Promise<void>
  remove: (skill: AiSkill) => Promise<void>
}

export function useSkillsPage(connectionId: string | null): SkillsPage {
  const [data, setData] = useState<SkillsData>(EMPTY_SKILLS)

  const reload = useCallback(async () => {
    try {
      setData(await fetchSkills(connectionId))
      await refreshLoadedProfiles()
    } catch (error) {
      logLoadFailure(error)
    }
  }, [connectionId])

  useEffect(() => {
    fetchSkills(connectionId).then(setData).catch(logLoadFailure)
  }, [connectionId])

  const remove = useCallback(
    async (skill: AiSkill) => {
      try {
        await deleteAiSkill(skill.id)
        await reload()
      } catch (error) {
        showErrorToast('Could not delete the skill', toErrorMessage(error))
      }
    },
    [reload]
  )

  return { data: data, reload: reload, remove: remove }
}
