import type { LiveEntry, LiveTurn } from '../../stores/ai-store/sessions'
import type { AssistantEntry } from './chat-timeline'
import { toolCallKind } from './tool-evidence-model'

type StreamEntry = Extract<LiveEntry, { kind: 'text' | 'thinking' }>

export interface LiveEntryContext {
  streaming: boolean
  toolRounds: Set<number>
  investigatingRound: number | null
}

export function liveAssistant(
  entry: StreamEntry,
  key: string,
  context: LiveEntryContext
): AssistantEntry {
  const hasCalls = context.toolRounds.has(entry.round)
  const undecided = !hasCalls && entry.round === context.investigatingRound
  const isThinking = entry.kind === 'thinking'
  const isPrologue = hasCalls || (undecided && isThinking)
  return {
    kind: 'assistant',
    key: key,
    round: entry.round,
    role: isPrologue ? 'prologue' : 'answer',
    text: isThinking ? '' : entry.text,
    thinking: isThinking ? entry.text : '',
    streaming: context.streaming,
    provisional: undecided && !isThinking,
  }
}

export function modelIndicators(live: LiveTurn, hasPendingReview: boolean) {
  const inactive = live.finished || live.readSummary !== undefined || hasPendingReview
  if (inactive) return { waiting: false, streaming: false }
  const waiting = live.phase !== null || live.entries.length === 0
  return { waiting: waiting, streaming: !waiting }
}

export function modelProjection(live: LiveTurn) {
  const modelRound = live.modelRound
  const stillInvestigating = !live.finished && modelRound?.phase === 'investigating'
  const canGroupLive = !live.finished && modelRound?.phase !== 'finalAnswer'
  return {
    investigatingRound: stillInvestigating ? modelRound.round : null,
    groupContext: canGroupLive ? { currentRound: modelRound?.round ?? null } : null,
  }
}

export function isHiddenTurnEndDenial(
  entry: LiveEntry,
  modelRound: LiveTurn['modelRound']
): boolean {
  if (modelRound?.phase !== 'reviewingMemories') return false
  if (entry.kind !== 'tool') return false
  if (entry.round !== modelRound.round) return false
  return entry.call.state === 'denied' && toolCallKind(entry.call.tool) !== 'memory'
}

export function liveToolRounds(entries: LiveEntry[]): Set<number> {
  return new Set(entries.flatMap((entry) => (entry.kind === 'tool' ? [entry.round] : [])))
}
