import { compareDesc, parseISO } from 'date-fns'
import type { ChatSnapshot } from '../../../lib/ai-commands'
import { ageLabel } from '../../../lib/relative-time'

const LINE_BREAK = '\n'
const MARKDOWN_MARKS = /\*\*|__|`|^#+\s*/g

export interface ChatState {
  text: string
  needsAttention: boolean
}

export function chatState(chat: ChatSnapshot, awaitsDecision: boolean): ChatState {
  if (awaitsDecision) return { text: 'Needs your decision', needsAttention: true }
  if (chat.activeTurn !== null) return { text: 'Working', needsAttention: false }
  return { text: ageLabel(chat.createdAt), needsAttention: false }
}

export function newestFirst(chats: ChatSnapshot[]): ChatSnapshot[] {
  return [...chats].sort((left, right) =>
    compareDesc(parseISO(left.createdAt), parseISO(right.createdAt))
  )
}

export function hasMessages(chat: ChatSnapshot): boolean {
  return chat.transcript.exchanges.length > 0
}

function lastAnswer(chat: ChatSnapshot): string {
  const turns = chat.transcript.exchanges.flatMap((exchange) => exchange.turns)
  const answers = turns.flatMap((turn) => (turn.kind === 'assistantText' ? [turn.text] : []))
  return answers[answers.length - 1] ?? ''
}

export function answerPreview(chat: ChatSnapshot): string {
  const firstLine = lastAnswer(chat).trim().split(LINE_BREAK)[0]
  return firstLine.replace(MARKDOWN_MARKS, '')
}
