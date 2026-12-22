import type { ChatSnapshot } from '../../types/assistant'
import { filterRecord } from '../../lib/record-utils'
import type { LiveTurn } from './live-turn'

export interface StepGroupPreference {
  open?: boolean
  openRows?: string[]
}

type ChatStepPreferences = Record<string, StepGroupPreference>

export type StepGroupPreferences = Record<string, ChatStepPreferences>

export function stepGroupKey(callId: string): string {
  return `steps-${callId}`
}

export function withToggledRow(openRows: string[], rowKey: string): string[] {
  if (openRows.includes(rowKey)) return openRows.filter((openRow) => openRow !== rowKey)
  return [...openRows, rowKey]
}

interface PreferenceUpdate {
  chatId: string
  groupKey: string
  preference: StepGroupPreference
}

export function withStepGroupPreference(
  preferences: StepGroupPreferences,
  { chatId, groupKey, preference }: PreferenceUpdate
): StepGroupPreferences {
  const chatPreferences = preferences[chatId] ?? {}
  return {
    ...preferences,
    [chatId]: {
      ...chatPreferences,
      [groupKey]: { ...chatPreferences[groupKey], ...preference },
    },
  }
}

interface SnapshotGroupSource {
  chats: ChatSnapshot[]
  previousChats: ChatSnapshot[]
  liveTurns: Record<string, LiveTurn>
}

function committedGroupKeys(chat: ChatSnapshot): Set<string> {
  const calls = chat.transcript.exchanges.flatMap((exchange) => {
    const turns = exchange.turns.flatMap((turn) => (turn.kind === 'toolRound' ? turn.calls : []))
    return [...turns, ...(exchange.turnEnd?.calls ?? [])]
  })
  return new Set(calls.map((call) => stepGroupKey(call.callId)))
}

function retainedChatPreferences(
  preferences: ChatStepPreferences,
  chat: ChatSnapshot,
  liveTurn: LiveTurn | undefined
): ChatStepPreferences {
  const keys = committedGroupKeys(chat)
  for (const entry of liveTurn?.entries ?? []) {
    if (entry.kind === 'tool') keys.add(stepGroupKey(entry.call.callId))
  }
  return filterRecord(preferences, (key) => keys.has(key))
}

export function retainStepGroupPreferences(
  preferences: StepGroupPreferences,
  { chats, previousChats, liveTurns }: SnapshotGroupSource
): StepGroupPreferences {
  const currentChatIds = new Set(chats.map((chat) => chat.chat))
  const next = { ...preferences }
  for (const previous of previousChats) {
    if (!currentChatIds.has(previous.chat)) delete next[previous.chat]
  }
  for (const chat of chats) {
    const saved = next[chat.chat]
    if (!saved) continue
    const retained = retainedChatPreferences(saved, chat, liveTurns[chat.chat])
    if (Object.keys(retained).length === 0) {
      delete next[chat.chat]
      continue
    }
    next[chat.chat] = retained
  }
  return next
}
