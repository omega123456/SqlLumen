import type {
  AssistantEventPayload,
  CompactionRecord,
  ModelPhase,
  ReadSummary,
  RecalledMemory,
  RecordedResult,
  SkillInvocation,
  ToolCallFinished,
  ToolStatus,
} from '../../types/assistant'

export type LiveToolState = ToolStatus | 'running'

export interface LiveToolCall {
  callId: string
  tool: string
  input: unknown
  label: string | null
  target: string | null
  state: LiveToolState
  message: string | null
  result: RecordedResult | null
}

export type LiveEntry =
  | { kind: 'text'; round: number; text: string }
  | { kind: 'thinking'; round: number; text: string }
  | { kind: 'tool'; round: number; call: LiveToolCall }
  | { kind: 'notice'; round: number; text: string }
  | { kind: 'compaction'; record: CompactionRecord }

export type WaitingPhase = ModelPhase | 'summarising'

export interface LiveTurn {
  turnId: string
  startedSequence: number
  question: string
  skill?: SkillInvocation
  recalledMemories?: RecalledMemory[]
  phase: WaitingPhase | null
  modelRound?: { round: number; phase: ModelPhase }
  finished?: boolean
  entries: LiveEntry[]
  readSummary?: ReadSummary
}

type ToolCallDenial = Extract<AssistantEventPayload, { kind: 'toolCallDenied' }>

export function withEntry(live: LiveTurn, entry: LiveEntry): LiveTurn {
  return { ...live, phase: null, entries: [...live.entries, entry] }
}

export function finishToolEntry(entry: LiveEntry, finished: ToolCallFinished): LiveEntry {
  const isFinishedCall = entry.kind === 'tool' && entry.call.callId === finished.callId
  if (!isFinishedCall) return entry
  return {
    ...entry,
    call: {
      ...entry.call,
      state: finished.status,
      message: finished.message,
      result: finished.result,
    },
  }
}

export function denyTool(live: LiveTurn, denied: ToolCallDenial): LiveTurn {
  const started = live.entries.some(
    (entry) => entry.kind === 'tool' && entry.call.callId === denied.callId
  )
  if (started) {
    const finished: ToolCallFinished = {
      callId: denied.callId,
      round: denied.round,
      status: 'denied',
      message: denied.reason,
      result: null,
    }
    return { ...live, entries: live.entries.map((entry) => finishToolEntry(entry, finished)) }
  }
  return withEntry(live, {
    kind: 'tool',
    round: denied.round,
    call: {
      callId: denied.callId,
      tool: denied.tool,
      input: null,
      label: null,
      target: null,
      state: 'denied',
      message: denied.reason,
      result: null,
    },
  })
}
