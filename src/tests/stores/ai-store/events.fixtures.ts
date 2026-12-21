import type { ChatOutcome, LiveEntry } from '../../../stores/ai-store/sessions'
import {
  CALL_1,
  RECORDED_RESULT_FIXTURE,
  SELECT_ON_ACCESS,
  SEQUENCE_FIVE,
  SEQUENCE_SIX,
  assistantEvent,
} from './store.fixtures'

export const LIVE_STREAM_EVENTS = [
  assistantEvent(SEQUENCE_FIVE, { kind: 'turnStarted', question: 'Why?' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'modelWaiting', round: 1, phase: 'investigating' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'thinkingDelta', round: 1, text: 'A' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'thinkingDelta', round: 1, text: 'B' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'textDelta', round: 1, text: 'Hi ' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'textDelta', round: 1, text: 'there' }),
  assistantEvent(SEQUENCE_SIX, {
    kind: 'toolCallStarted',
    callId: CALL_1,
    round: 1,
    tool: 'handbook_read_document',
    label: null,
    target: null,
    input: { document: 'delivery-codes' },
  }),
  assistantEvent(SEQUENCE_SIX, {
    kind: 'toolCallStarted',
    callId: 'call-denied',
    round: 1,
    tool: 'read_data',
    label: null,
    target: null,
    input: null,
  }),
  assistantEvent(SEQUENCE_SIX, {
    kind: 'toolCallDenied',
    callId: 'call-denied',
    round: 1,
    tool: 'read_data',
    reason: 'Writes are never allowed',
  }),
  assistantEvent(SEQUENCE_SIX, {
    kind: 'toolCallFinished',
    callId: CALL_1,
    round: 1,
    status: 'completed',
    message: null,
    result: RECORDED_RESULT_FIXTURE,
  }),
  assistantEvent(SEQUENCE_SIX, {
    kind: 'toolCallDenied',
    callId: 'call-denied-before-start',
    round: 2,
    tool: 'read_data',
    reason: 'Writes are never allowed',
  }),
  assistantEvent(SEQUENCE_SIX, { kind: 'hookNotice', round: 1, text: 'Repeat skipped' }),
  assistantEvent(SEQUENCE_SIX, { kind: 'accessChanged', access: SELECT_ON_ACCESS }),
]

export const LIVE_STREAM_ENTRIES: LiveEntry[] = [
  { kind: 'thinking', round: 1, text: 'AB' },
  { kind: 'text', round: 1, text: 'Hi there' },
  {
    kind: 'tool',
    round: 1,
    call: {
      callId: CALL_1,
      tool: 'handbook_read_document',
      input: { document: 'delivery-codes' },
      label: null,
      target: null,
      state: 'completed',
      message: null,
      result: RECORDED_RESULT_FIXTURE,
    },
  },
  {
    kind: 'tool',
    round: 1,
    call: {
      callId: 'call-denied',
      tool: 'read_data',
      input: null,
      label: null,
      target: null,
      state: 'denied',
      message: 'Writes are never allowed',
      result: null,
    },
  },
  {
    kind: 'tool',
    round: 2,
    call: {
      callId: 'call-denied-before-start',
      tool: 'read_data',
      input: null,
      label: null,
      target: null,
      state: 'denied',
      message: 'Writes are never allowed',
      result: null,
    },
  },
  { kind: 'notice', round: 1, text: 'Repeat skipped' },
]

export const LIMITED_OUTCOME: ChatOutcome = {
  outcome: 'roundLimit',
  roundLimit: 37,
  error: null,
  question: null,
}

export const TURN_LIMIT_REACHED = assistantEvent(SEQUENCE_SIX, {
  kind: 'turnFinished',
  outcome: LIMITED_OUTCOME.outcome,
  finalRound: 38,
  roundLimit: LIMITED_OUTCOME.roundLimit,
  error: LIMITED_OUTCOME.error,
})
