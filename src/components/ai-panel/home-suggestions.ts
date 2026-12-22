import { requestComposerFocus } from '../../stores/ai-store/activity'
import { attachSelection, type AttachmentRange } from '../../stores/ai-store/attachments'
import { setDraft } from '../../stores/ai-store/sessions'

const LINE_BREAK = '\n'

export interface OpenQuery {
  tabId: string
  label: string
  sql: string
}

const DATABASE_SUGGESTIONS = [
  'What is in this database?',
  'Which tables are the largest?',
  'How are these tables related?',
]

export function homeSuggestions(openQuery: OpenQuery | null): string[] {
  if (!openQuery) return DATABASE_SUGGESTIONS
  const { label } = openQuery
  return [`Explain ${label}`, `Find problems in ${label}`, `Make ${label} faster`]
}

function wholeTextRange(text: string): AttachmentRange {
  const lines = text.split(LINE_BREAK)
  const lastLine = lines[lines.length - 1]
  return {
    startLineNumber: 1,
    startColumn: 1,
    endLineNumber: lines.length,
    endColumn: lastLine.length + 1,
  }
}

export interface SuggestionChoice {
  connectionId: string
  suggestion: string
  openQuery: OpenQuery | null
}

export function applySuggestion({ connectionId, suggestion, openQuery }: SuggestionChoice): void {
  if (openQuery) {
    const { tabId, sql } = openQuery
    attachSelection({
      connectionId: connectionId,
      selection: { tabId: tabId, sql: sql, range: wholeTextRange(sql) },
    })
  }
  setDraft(connectionId, suggestion)
  requestComposerFocus(connectionId)
}
