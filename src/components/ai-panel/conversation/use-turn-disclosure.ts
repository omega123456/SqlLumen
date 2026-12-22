import { useState } from 'react'
import { setStepGroupPreference, useAssistantStore } from '../../../stores/ai-store/sessions'
import {
  stepGroupKey,
  withToggledRow,
  type StepGroupPreference,
} from '../../../stores/ai-store/step-group-preferences'
import { allRows, isCallRow, type ConversationTurn } from './conversation-turns'

const NO_OPEN_ROWS: string[] = []
const NO_PREFERENCE: StepGroupPreference = {}

function savedPreferenceKey(turn: ConversationTurn): string | null {
  const firstCall = allRows(turn).find(isCallRow)
  return firstCall ? stepGroupKey(firstCall.item.callId) : null
}

export interface RowDisclosure {
  openRows: string[]
  toggleRow: (rowKey: string) => void
}

export interface TurnDisclosure extends RowDisclosure {
  isOpen: boolean
  toggle: () => void
}

export interface TurnDisclosureSource {
  chatId: string
  turn: ConversationTurn
  isWorking: boolean
}

export function useTurnDisclosure({
  chatId,
  turn,
  isWorking,
}: TurnDisclosureSource): TurnDisclosure {
  const [localPreference, setLocalPreference] = useState(NO_PREFERENCE)
  const savedKey = savedPreferenceKey(turn)
  const savedPreference = useAssistantStore((state) =>
    savedKey ? state.stepGroups[chatId]?.[savedKey] : undefined
  )
  const preference = savedKey ? savedPreference : localPreference
  const isOpen = preference?.open ?? isWorking
  const openRows = preference?.openRows ?? NO_OPEN_ROWS

  const change = (update: StepGroupPreference) => {
    if (savedKey) {
      setStepGroupPreference(chatId, savedKey, update)
      return
    }
    setLocalPreference((current) => ({ ...current, ...update }))
  }

  return {
    isOpen: isOpen,
    openRows: openRows,
    toggle: () => change({ open: !isOpen }),
    toggleRow: (rowKey) => change({ openRows: withToggledRow(openRows, rowKey) }),
  }
}
