import { describe, expect, it } from 'vitest'
import {
  conversationTurns,
  withUnsavedQuestion,
} from '../../../../components/ai-panel/conversation/conversation-turns'
import { foldedRowCount } from '../../../../components/ai-panel/conversation/row-folding'
import {
  ANSWER_AFTER_NOTICE,
  FAILED_OUTCOME,
  LATE_ROWS,
  LONG_RUN_ROWS,
  LONG_RUN_WITH_PENDING_READ,
  ORDERED_ENTRIES,
  ORDERED_ROW_KEYS,
  REVIEW_WITHOUT_CALL,
  SAVED_TURNS,
  SKILL_OUTCOME,
  SKILL_TURNS,
  STOPPED_OUTCOME,
} from './conversation-turns.fixtures'

const EARLIER_ROWS_OF_LONG_RUN = 6

describe('conversationTurns', () => {
  it('orders rows, keeps a late call before the notice of its round and puts later rows after the answer', () => {
    const [turn, nextTurn] = conversationTurns(ORDERED_ENTRIES)
    expect(turn.rows.map((row) => row.key)).toEqual(ORDERED_ROW_KEYS)
    expect(turn.rowsAfterAnswer.map((row) => row.key)).toEqual(LATE_ROWS)
    expect(turn.answer?.text).toBe('First part. Second part.')
    expect(nextTurn.question).toBe('Next question')
    expect(nextTurn.markers.map((marker) => marker.kind)).toEqual([
      'instructionsUpdate',
      'compaction',
    ])
  })

  it('turns an earlier answer into a note and gives a review without a tool call its own row', () => {
    const [turn] = conversationTurns(ANSWER_AFTER_NOTICE)
    expect(turn.rows).toMatchObject([
      { kind: 'note', text: 'Draft answer' },
      { kind: 'notice', text: 'Check the totals' },
    ])
    expect(turn.answer?.text).toBe('Final answer')

    const [restored] = conversationTurns(REVIEW_WITHOUT_CALL)
    expect(restored.question).toBeNull()
    expect(restored.rows).toMatchObject([
      { kind: 'call', key: 'call-1', item: { tool: 'read_data', target: '`shop`.`deliveries`' } },
    ])
  })

  it('adds a question back only when the harness dropped its exchange', () => {
    const questions = withUnsavedQuestion(SAVED_TURNS, FAILED_OUTCOME).map((turn) => turn.question)
    expect(withUnsavedQuestion(SAVED_TURNS, undefined)).toBe(SAVED_TURNS)
    expect(questions).toEqual(['Same question', 'Same question'])
    expect(withUnsavedQuestion(SAVED_TURNS, STOPPED_OUTCOME)).toBe(SAVED_TURNS)
    expect(withUnsavedQuestion(SKILL_TURNS, SKILL_OUTCOME)).toBe(SKILL_TURNS)
  })

  it('folds older finished rows of a long run but never a read that needs you', () => {
    expect(foldedRowCount(LONG_RUN_ROWS)).toBe(EARLIER_ROWS_OF_LONG_RUN)
    expect(foldedRowCount(LONG_RUN_WITH_PENDING_READ)).toBe(0)
  })
})
