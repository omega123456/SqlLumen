import type { ReadSummary, RecalledMemory } from '../../../lib/ai-commands'
import type { ChatOutcome, WaitingPhase } from '../../../stores/ai-store/sessions'
import {
  userSkillQuestion,
  type ReviewEntry,
  type SkillRun,
  type TimelineEntry,
} from '../chat-timeline'
import { reviewCallId } from '../chat-timeline-reviews'
import { targetOf } from '../query-review-support'
import type { EvidenceItem } from '../tool-evidence-model'
import { hasVisibleText } from '../visible-text'

export type MarkerEntry = Extract<TimelineEntry, { kind: 'compaction' | 'instructionsUpdate' }>

export interface CallRow {
  kind: 'call'
  key: string
  round: number
  item: EvidenceItem
  review: ReviewEntry | null
}

export interface ThoughtRow {
  kind: 'thought'
  key: string
  round: number
  text: string
  streaming: boolean
}

export type WorkRow =
  | { kind: 'memories'; key: string; memories: RecalledMemory[] }
  | { kind: 'skill'; key: string; run: SkillRun }
  | ThoughtRow
  | { kind: 'note'; key: string; round: number; text: string }
  | { kind: 'notice'; key: string; round: number; text: string }
  | CallRow

export interface TurnAnswer {
  round: number
  text: string
  streaming: boolean
  provisional: boolean
}

export interface ConversationTurn {
  question: string | null
  skill: string | null
  markers: MarkerEntry[]
  rows: WorkRow[]
  answer: TurnAnswer | null
  rowsAfterAnswer: WorkRow[]
  waiting: { phase: WaitingPhase | null } | null
  readSummary: ReadSummary | null
}

const EMPTY_TURN: ConversationTurn = {
  question: null,
  skill: null,
  markers: [],
  rows: [],
  answer: null,
  rowsAfterAnswer: [],
  waiting: null,
  readSummary: null,
}

const REVIEWED_TOOL = 'read_data'
const REVIEW_ONLY_ROUND = 0

export function isCallRow(row: WorkRow): row is CallRow {
  return row.kind === 'call'
}

export function allRows(turn: ConversationTurn): WorkRow[] {
  return [...turn.rows, ...turn.rowsAfterAnswer]
}

function nextRowKey(turn: ConversationTurn, kind: WorkRow['kind']): string {
  const ordinal = allRows(turn).filter((row) => row.kind === kind).length
  return `${kind}-${ordinal}`
}

function withRow(turn: ConversationTurn, row: WorkRow): ConversationTurn {
  if (turn.answer) return { ...turn, rowsAfterAnswer: insertedRow(turn.rowsAfterAnswer, row) }
  return { ...turn, rows: insertedRow(turn.rows, row) }
}

function insertedRow(rows: WorkRow[], row: WorkRow): WorkRow[] {
  if (!isCallRow(row)) return [...rows, row]
  const firstNotice = rows.findIndex(
    (candidate) => candidate.kind === 'notice' && candidate.round === row.round
  )
  if (firstNotice === -1) return [...rows, row]
  return [...rows.slice(0, firstNotice), row, ...rows.slice(firstNotice)]
}

function withUpdatedRows(
  turn: ConversationTurn,
  update: (row: WorkRow) => WorkRow
): ConversationTurn {
  return {
    ...turn,
    rows: turn.rows.map(update),
    rowsAfterAnswer: turn.rowsAfterAnswer.map(update),
  }
}

type AssistantTimelineEntry = Extract<TimelineEntry, { kind: 'assistant' }>

function withThinking(turn: ConversationTurn, entry: AssistantTimelineEntry): ConversationTurn {
  if (!hasVisibleText(entry.thinking)) return turn
  const isSameThought = (row: WorkRow) => row.kind === 'thought' && row.round === entry.round
  const earlier = allRows(turn).find(isSameThought)
  if (!earlier) {
    return withRow(turn, {
      kind: 'thought',
      key: nextRowKey(turn, 'thought'),
      round: entry.round,
      text: entry.thinking,
      streaming: entry.streaming,
    })
  }
  return withUpdatedRows(turn, (row) => {
    if (row !== earlier) return row
    if (row.kind !== 'thought') return row
    return { ...row, text: `${row.text}${entry.thinking}`, streaming: entry.streaming }
  })
}

interface RoundText {
  round: number
  text: string
}

function withNote(turn: ConversationTurn, { round, text }: RoundText): ConversationTurn {
  if (!hasVisibleText(text)) return turn
  return withRow(turn, {
    kind: 'note',
    key: nextRowKey(turn, 'note'),
    round: round,
    text: text,
  })
}

function withAnswerDemoted(turn: ConversationTurn): ConversationTurn {
  if (!turn.answer) return turn
  const reopened: ConversationTurn = { ...turn, answer: null, rowsAfterAnswer: [] }
  const withFormerAnswer = withNote(reopened, turn.answer)
  return { ...withFormerAnswer, rows: [...withFormerAnswer.rows, ...turn.rowsAfterAnswer] }
}

function withAnswer(turn: ConversationTurn, entry: AssistantTimelineEntry): ConversationTurn {
  if (entry.text === '') return turn
  const provisional = entry.provisional === true
  const { answer } = turn
  if (answer?.round === entry.round) {
    const text = `${answer.text}${entry.text}`
    return {
      ...turn,
      answer: { ...answer, text: text, streaming: entry.streaming, provisional: provisional },
    }
  }
  return {
    ...withAnswerDemoted(turn),
    answer: {
      round: entry.round,
      text: entry.text,
      streaming: entry.streaming,
      provisional: provisional,
    },
  }
}

function withAssistantText(
  turn: ConversationTurn,
  entry: AssistantTimelineEntry
): ConversationTurn {
  const thoughtful = withThinking(turn, entry)
  if (entry.role === 'prologue') return withNote(thoughtful, entry)
  return withAnswer(thoughtful, entry)
}

function reviewedItem(item: EvidenceItem, review: ReviewEntry): EvidenceItem {
  return { ...item, target: item.target ?? targetOf(review) }
}

function reviewOnlyRow(callId: string, review: ReviewEntry): CallRow {
  const item: EvidenceItem = {
    callId: callId,
    tool: REVIEWED_TOOL,
    label: null,
    target: targetOf(review),
    input: null,
    state: review.finished ? 'completed' : 'running',
    message: null,
    result: null,
  }
  return { kind: 'call', key: callId, round: REVIEW_ONLY_ROUND, item: item, review: review }
}

function withReview(turn: ConversationTurn, review: ReviewEntry): ConversationTurn {
  const callId = reviewCallId(review)
  if (!callId) return turn
  const isKnownCall = allRows(turn).some((row) => row.key === callId)
  if (!isKnownCall) return withRow(turn, reviewOnlyRow(callId, review))
  return withUpdatedRows(turn, (row) => {
    if (!isCallRow(row)) return row
    if (row.key !== callId) return row
    return { ...row, item: reviewedItem(row.item, review), review: review }
  })
}

type EntryFolders = {
  [TKind in TimelineEntry['kind']]: (
    turn: ConversationTurn,
    entry: Extract<TimelineEntry, { kind: TKind }>
  ) => ConversationTurn
}

const ENTRY_FOLDERS: EntryFolders = {
  user: (turn, entry) => ({ ...turn, question: entry.text, skill: entry.skill ?? null }),
  instructionsUpdate: (turn, entry) => ({ ...turn, markers: [...turn.markers, entry] }),
  compaction: (turn, entry) => ({ ...turn, markers: [...turn.markers, entry] }),
  recalledMemories: (turn, entry) =>
    withRow(turn, {
      kind: 'memories',
      key: nextRowKey(turn, 'memories'),
      memories: entry.memories,
    }),
  skillRun: (turn, entry) =>
    withRow(turn, { kind: 'skill', key: nextRowKey(turn, 'skill'), run: entry.run }),
  assistant: withAssistantText,
  evidence: (turn, entry) =>
    withRow(turn, {
      kind: 'call',
      key: entry.item.callId,
      round: entry.round,
      item: entry.item,
      review: null,
    }),
  notice: (turn, entry) =>
    withRow(turn, {
      kind: 'notice',
      key: nextRowKey(turn, 'notice'),
      round: entry.round,
      text: entry.text,
    }),
  review: withReview,
  readSummary: (turn, entry) => ({ ...turn, readSummary: entry.summary }),
  waiting: (turn, entry) => ({ ...turn, waiting: { phase: entry.phase } }),
}

function withEntry(turn: ConversationTurn, entry: TimelineEntry): ConversationTurn {
  const fold = ENTRY_FOLDERS[entry.kind] as (
    turn: ConversationTurn,
    entry: TimelineEntry
  ) => ConversationTurn
  return fold(turn, entry)
}

function startsNextTurn(turn: ConversationTurn, entry: TimelineEntry): boolean {
  if (turn === EMPTY_TURN) return false
  if (entry.kind === 'instructionsUpdate') return true
  const hasOnlyMarkers = turn.question === null && allRows(turn).length === 0
  return entry.kind === 'user' && !hasOnlyMarkers
}

export function conversationTurns(entries: TimelineEntry[]): ConversationTurn[] {
  const turns: ConversationTurn[] = []
  let current = EMPTY_TURN
  for (const entry of entries) {
    if (startsNextTurn(current, entry)) {
      turns.push(current)
      current = EMPTY_TURN
    }
    current = withEntry(current, entry)
  }
  if (current !== EMPTY_TURN) turns.push(current)
  return turns
}

const DISCARDING_OUTCOMES = new Set<ChatOutcome['outcome']>(['failed', 'setupRequired'])

function sentQuestion(turn: ConversationTurn | undefined): string | null {
  if (!turn) return null
  const isBareSkill = turn.question === ''
  if (turn.skill && isBareSkill) return userSkillQuestion(turn.skill)
  return turn.question
}

function wasDiscarded(turns: ConversationTurn[], { outcome, question }: ChatOutcome): boolean {
  if (DISCARDING_OUTCOMES.has(outcome)) return true
  return sentQuestion(turns[turns.length - 1]) !== question
}

export function withUnsavedQuestion(
  turns: ConversationTurn[],
  outcome: ChatOutcome | undefined
): ConversationTurn[] {
  if (!outcome?.question) return turns
  if (!wasDiscarded(turns, outcome)) return turns
  return [...turns, { ...EMPTY_TURN, question: outcome.question }]
}
