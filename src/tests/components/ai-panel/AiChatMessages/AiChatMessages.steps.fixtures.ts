import type {
  Exchange,
  ToolCallRecord,
  ToolResultRecord,
  TranscriptTurn,
  TurnEndRecord,
} from '../../../../types/assistant'
import type { LiveEntry, LiveTurn } from '../../../../stores/ai-store/sessions'
import {
  makeApprovalSnapshot,
  makeCallIdentity,
  makeChatSnapshot,
  makeOperationMetrics,
  makeOperationSnapshot,
  NO_OPERATION_METRICS,
} from '../../../helpers/ai-test-utils'
import { TURN_1, assistantEvent } from '../../../stores/ai-store/store.fixtures'
import { EXTENSION_REASON, LONG_READ_LIMIT_SECONDS } from '../assistant.fixtures'

export const EARLIER_THINKING = 'First, check the schema and the saved result.'
export const CURRENT_THINKING = 'Now check the column definitions.'
export const INTERIM_TEXT = 'I found a stored result.'
export const PROVISIONAL_TEXT = 'The column definitions provide a clue.'
export const FINAL_ANSWER = 'The data confirms the answer.'
export const ANSWER_THINKING = 'Explain the result to the user.'
export const FAILURE_REASON = 'This result is not JSON.'
export const NOTICE_TEXT = 'The last rounds added no new evidence.'

export const SUMMARY = {
  flat: '2 steps · no data read',
  finished: '3 steps · no data read · 1 failed',
  reviewed: '8 steps · 3 queries, 103+ rows · 134 s · 2 failed',
  running: 'Working · step 3',
  betweenSteps: 'Investigating… · 1 failed',
  afterPrologue: 'Working · step 4 · 1 failed',
  paused: 'Paused for your decision · 1 failed',
  runningRemote: 'Working · step 4 · 1 failed',
}

export const FINISHED_ANNOUNCEMENT = 'Finished: 3 steps, 1 failed'
export const REVIEWED_ANNOUNCEMENT = 'Finished: 4 steps, 2 failed, 1 query timed out'

export const FLAT_ROWS = ['Searched the schema', 'Saved a connection memory']
export const REVIEWED_ROWS = [
  'Searched the schema',
  'Saved a connection memory',
  'Queried a stored result failed',
  'Read shop.deliveries 100+ rows · 0.4 s',
  'Checked a stored result',
  'Read lines of a stored result',
  'Read shop.carrier_events timed out',
  'Read shop.carrier_events 3 rows · 74 s of 5 min',
]
export const TURN_END_ROWS = [
  'Saved a connection memory',
  'Updated a connection memory',
  'Deleted a connection memory',
]
export const PENDING_ROW = 'Read shop.deliveries needs you'
export const TIMED_OUT_ROW = 'Read shop.deliveries timed out'
export const TIMED_OUT_REASON = 'Timed out after 1 min'
export const RUNNING_REMOTE_ROW = 'Used codemap_trace on forge-mcp running'
export const FINISHED_REMOTE_ROW = 'Used codemap_trace on forge-mcp'

const SEARCH_CALL: ToolCallRecord = {
  callId: 'step-search',
  tool: 'search_schema',
  arguments: {},
  canonicalKey: null,
}
const SAVE_CALL: ToolCallRecord = {
  callId: 'step-memory',
  tool: 'save_memory',
  arguments: { type: 'domain', content: 'Failed deliveries require a postal code.' },
  canonicalKey: null,
}
const QUERY_CALL: ToolCallRecord = {
  callId: 'step-query',
  tool: 'result_query',
  arguments: {},
  canonicalKey: null,
}
const READ_CALL: ToolCallRecord = {
  callId: 'step-read',
  tool: 'read_data',
  arguments: {},
  canonicalKey: null,
}
export const NEXT_CALL: ToolCallRecord = {
  callId: 'step-inspect',
  tool: 'inspect_table',
  arguments: { database: 'shop', table: 'deliveries' },
  canonicalKey: null,
}

function completed(call: ToolCallRecord): ToolResultRecord {
  return {
    callId: call.callId,
    tool: call.tool,
    canonicalKey: null,
    status: 'completed',
    content: '',
    reference: null,
    completeness: 'complete',
    intact: true,
  }
}

const FAILED_QUERY: ToolResultRecord = {
  ...completed(QUERY_CALL),
  status: 'failed',
  message: FAILURE_REASON,
  intact: false,
}

const START_ROUND: Extract<TranscriptTurn, { kind: 'toolRound' }> = {
  kind: 'toolRound',
  calls: [SEARCH_CALL, SAVE_CALL],
  results: [completed(SEARCH_CALL), completed(SAVE_CALL)],
  thinking: EARLIER_THINKING,
  interimText: INTERIM_TEXT,
}
const GROUPED_ROUND: Extract<TranscriptTurn, { kind: 'toolRound' }> = {
  ...START_ROUND,
  calls: [...START_ROUND.calls, QUERY_CALL],
  results: [...START_ROUND.results, FAILED_QUERY],
}
const QUESTION = 'Which deliveries are affected?'
const ANSWER = { kind: 'assistantText', text: FINAL_ANSWER, thinking: ANSWER_THINKING } as const
const GROUPED_EXCHANGE: Exchange = { question: QUESTION, turns: [GROUPED_ROUND, ANSWER] }

export const LIVE_CHAT = makeChatSnapshot({ activeTurn: TURN_1 })
export const GROUPED_CHAT = makeChatSnapshot({ transcript: { exchanges: [GROUPED_EXCHANGE] } })
export const FLAT_CHAT = makeChatSnapshot({
  transcript: { exchanges: [{ ...GROUPED_EXCHANGE, turns: [START_ROUND, ANSWER] }] },
})

const POST_REVIEW_CALLS: ToolCallRecord[] = [
  { callId: 'step-metadata', tool: 'result_metadata', arguments: {}, canonicalKey: null },
  { callId: 'step-lines', tool: 'result_read_lines', arguments: {}, canonicalKey: null },
]
const END_CALLS: ToolCallRecord[] = [
  { ...SAVE_CALL, callId: 'turn-end-save', arguments: {} },
  { callId: 'turn-end-edit', tool: 'edit_memory', arguments: {}, canonicalKey: null },
  { callId: 'turn-end-delete', tool: 'delete_memory', arguments: {}, canonicalKey: null },
]
const TURN_END: TurnEndRecord = {
  hook: 'memory_review',
  tool: 'memory_review',
  callId: 'synthetic-memory-review',
  payload: '{}',
  ack: 'Memory review complete.',
  calls: END_CALLS,
  results: END_CALLS.map(completed),
}
const OPERATION = makeOperationSnapshot()
const TIMED_OUT_METRICS = makeOperationMetrics({ rows: null, elapsedMs: 60_000 })
const REVIEWED_READ: ToolResultRecord = {
  ...completed(READ_CALL),
  operation: {
    operationId: OPERATION.operationId,
    details: OPERATION.details,
    terminal: { terminal: 'completed' },
    metrics: makeOperationMetrics({ rows: { returned: 100, more: true } }),
  },
}
const TIMED_OUT_READ_CALL: ToolCallRecord = { ...READ_CALL, callId: 'step-read-carriers' }
const TIMED_OUT_READ = {
  ...completed(TIMED_OUT_READ_CALL),
  status: 'timedOut',
  operation: {
    operationId: 'op-carriers',
    details: {
      ...OPERATION.details,
      target: '`shop`.`carrier_events`',
      statement: 'SELECT `carrier` FROM `shop`.`carrier_events` LIMIT 50',
      boundValues: [],
    },
    terminal: { terminal: 'timedOut' },
    metrics: TIMED_OUT_METRICS,
  },
} satisfies ToolResultRecord
const RETRY_ELAPSED_MS = 74_000
const RETRY_RETURNED_ROWS = 3
const RETRY_READ_CALL: ToolCallRecord = {
  ...TIMED_OUT_READ_CALL,
  callId: 'step-retry-carriers',
  arguments: { longerLimit: { reason: EXTENSION_REASON } },
}
const RETRY_READ: ToolResultRecord = {
  ...completed(RETRY_READ_CALL),
  operation: {
    ...TIMED_OUT_READ.operation,
    operationId: 'op-retry-carriers',
    details: { ...TIMED_OUT_READ.operation.details, timeLimitSeconds: LONG_READ_LIMIT_SECONDS },
    terminal: { terminal: 'completed' },
    metrics: makeOperationMetrics({
      rows: { returned: RETRY_RETURNED_ROWS, more: false },
      elapsedMs: RETRY_ELAPSED_MS,
    }),
  },
}
const POST_REVIEW_ROUND_CALLS = [...POST_REVIEW_CALLS, TIMED_OUT_READ_CALL]
export const REVIEWED_CHAT = makeChatSnapshot({
  transcript: {
    exchanges: [
      {
        ...GROUPED_EXCHANGE,
        turns: [
          GROUPED_ROUND,
          { kind: 'toolRound', interimText: null, calls: [READ_CALL], results: [REVIEWED_READ] },
          { kind: 'userNotice', text: NOTICE_TEXT },
          {
            kind: 'toolRound',
            interimText: null,
            calls: POST_REVIEW_ROUND_CALLS,
            results: [...POST_REVIEW_CALLS.map(completed), TIMED_OUT_READ],
          },
          { kind: 'toolRound', interimText: null, calls: [RETRY_READ_CALL], results: [RETRY_READ] },
          ANSWER,
        ],
        turnEnd: TURN_END,
        readSummary: { successful: 2, limited: 0, unsuccessful: 1 },
      },
    ],
  },
})

export function liveCall(call: ToolCallRecord, state: 'completed' | 'running'): LiveEntry {
  return {
    kind: 'tool',
    round: 1,
    call: {
      callId: call.callId,
      tool: call.tool,
      input: call.arguments,
      label: null,
      target: null,
      state: state,
      message: null,
      result: null,
    },
  }
}

export const LIVE_GROUP: LiveTurn = {
  turnId: TURN_1,
  startedSequence: 1,
  phase: null,
  modelRound: { round: 1, phase: 'investigating' },
  question: QUESTION,
  entries: [
    { kind: 'thinking', round: 1, text: EARLIER_THINKING },
    { kind: 'text', round: 1, text: INTERIM_TEXT },
    liveCall(SEARCH_CALL, 'completed'),
    liveCall(SAVE_CALL, 'completed'),
    liveCall(QUERY_CALL, 'running'),
  ],
}

export const FAILED_QUERY_EVENT = assistantEvent(2, {
  kind: 'toolCallFinished',
  callId: QUERY_CALL.callId,
  round: 1,
  status: 'failed',
  message: FAILURE_REASON,
  result: null,
})
const APPROVAL = makeApprovalSnapshot()
const READ_IDENTITY = makeCallIdentity({ call: READ_CALL.callId })
const PENDING_READ_OPERATION = makeOperationSnapshot({
  identity: READ_IDENTITY,
  state: { state: 'awaitingApproval' },
})
export const START_READ_REVIEW = [
  assistantEvent(3, {
    kind: 'toolCallStarted',
    callId: READ_CALL.callId,
    round: 1,
    tool: READ_CALL.tool,
    input: READ_CALL.arguments,
    label: null,
    target: null,
  }),
  assistantEvent(4, { kind: 'operationUpdated', operation: PENDING_READ_OPERATION }),
  assistantEvent(5, {
    kind: 'approvalRequested',
    approval: { ...APPROVAL, request: { ...APPROVAL.request, identity: READ_IDENTITY } },
  }),
]
export const READ_STARTED_EVENTS = [
  assistantEvent(6, {
    kind: 'approvalResolved',
    approvalId: APPROVAL.approvalId,
    resolution: 'approved',
  }),
  assistantEvent(7, {
    kind: 'operationUpdated',
    operation: { ...PENDING_READ_OPERATION, state: { state: 'running' } },
  }),
]
export const READ_TIMED_OUT_EVENTS = [
  assistantEvent(8, {
    kind: 'operationFinished',
    operationId: PENDING_READ_OPERATION.operationId,
    identity: READ_IDENTITY,
    terminal: { terminal: 'timedOut' },
    metrics: TIMED_OUT_METRICS,
  }),
  assistantEvent(9, {
    kind: 'toolCallFinished',
    callId: READ_CALL.callId,
    round: 1,
    status: 'timedOut',
    message: null,
    result: null,
  }),
]
export const ANSWER_AFTER_READ_EVENTS = [
  assistantEvent(10, { kind: 'modelWaiting', phase: 'finalAnswer', round: 2 }),
  assistantEvent(11, { kind: 'textDelta', round: 2, text: FINAL_ANSWER }),
]

export const WAITING_EVENT = assistantEvent(3, {
  kind: 'modelWaiting',
  phase: 'investigating',
  round: 2,
})
export const NOTICE_EVENT = assistantEvent(3, { kind: 'hookNotice', round: 1, text: NOTICE_TEXT })
export const THINKING_EVENT = assistantEvent(4, {
  kind: 'thinkingDelta',
  round: 2,
  text: CURRENT_THINKING,
})
export const PROVISIONAL_TEXT_EVENT = assistantEvent(5, {
  kind: 'textDelta',
  round: 2,
  text: PROVISIONAL_TEXT,
})
export const NEXT_CALL_EVENT = assistantEvent(6, {
  kind: 'toolCallStarted',
  callId: NEXT_CALL.callId,
  round: 2,
  tool: NEXT_CALL.tool,
  label: null,
  target: null,
  input: NEXT_CALL.arguments,
})
export const FINAL_WAITING_EVENT = assistantEvent(3, {
  kind: 'modelWaiting',
  phase: 'finalAnswer',
  round: 2,
})
export const ANSWER_EVENT = assistantEvent(4, { kind: 'textDelta', round: 2, text: FINAL_ANSWER })
export const FINISHED_EVENT = assistantEvent(5, {
  kind: 'turnFinished',
  finalRound: 2,
  roundLimit: 25,
  outcome: 'answered',
  error: null,
})
export const OPEN_GROUP_PREFERENCES = {
  'steps-step-search': { open: true, openRows: ['thought-0'] },
}

const REMOTE_CALL_ID = 'step-remote'
const REMOTE_OPERATION = makeOperationSnapshot({
  operationId: 'op-remote',
  identity: makeCallIdentity({ call: REMOTE_CALL_ID }),
  details: {
    kind: 'remoteCall',
    label: 'codemap_trace',
    target: 'forge-mcp',
    statement: null,
    boundValues: [],
    timeLimitSeconds: null,
  },
})
export const REMOTE_OPERATION_EVENT = assistantEvent(3, {
  kind: 'operationUpdated',
  operation: REMOTE_OPERATION,
})
export const REMOTE_CALL_STARTED_EVENT = assistantEvent(4, {
  kind: 'toolCallStarted',
  callId: REMOTE_CALL_ID,
  round: 1,
  tool: 'call_remote_tool',
  label: 'codemap_trace',
  target: 'forge-mcp',
  input: { server: 'forge-mcp', tool: 'codemap_trace', arguments: {} },
})
export const REMOTE_CALL_FINISHED_EVENTS = [
  assistantEvent(5, {
    kind: 'operationFinished',
    operationId: REMOTE_OPERATION.operationId,
    identity: REMOTE_OPERATION.identity,
    terminal: { terminal: 'completed' },
    metrics: NO_OPERATION_METRICS,
  }),
  assistantEvent(6, {
    kind: 'toolCallFinished',
    callId: REMOTE_CALL_ID,
    round: 1,
    status: 'completed',
    message: null,
    result: null,
  }),
]

export const REVIEWING_MEMORIES_TURN: LiveTurn = {
  turnId: 'turn-reviewing',
  startedSequence: 1,
  question: 'One more?',
  phase: 'reviewingMemories',
  entries: [{ kind: 'text', round: 1, text: 'Live answer.' }],
}
