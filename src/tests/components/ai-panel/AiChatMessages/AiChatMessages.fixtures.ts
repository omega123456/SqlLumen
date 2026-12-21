import type { ChatSnapshot, CompactionRecord } from '../../../../lib/ai-commands'
import type { LiveTurn } from '../../../../stores/ai-store/sessions'
import {
  makeChatSnapshot,
  makeOperationMetrics,
  makeOperationSnapshot,
  NO_OPERATION_METRICS,
  SAMPLE_READ_LIMIT_SECONDS,
} from '../../../helpers/ai-test-utils'
import {
  APPROVAL_1_SNAPSHOT,
  CHAT_1,
  TURN_1,
  assistantEvent,
} from '../../../stores/ai-store/store.fixtures'

export const EMPTY_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-empty',
  title: 'New chat',
})

export const COMMITTED_HISTORY_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-committed-history',
  title: 'Committed reasoning and query runs',
  transcript: {
    exchanges: [
      {
        question: 'Count failed deliveries',
        turns: [
          {
            kind: 'toolRound',
            thinking: 'Need to query failed deliveries.',
            interimText: null,
            calls: [
              {
                callId: 'call-read-1',
                tool: 'read_data',
                arguments: { sources: [{ database: 'shop', table: 'deliveries' }] },
                canonicalKey: 'read_data:shop.deliveries',
              },
              {
                callId: 'call-denied-1',
                tool: 'read_data',
                arguments: { sources: [{ database: 'shop', table: 'secrets' }] },
                canonicalKey: 'read_data:shop.secrets',
              },
              {
                callId: 'call-remote-1',
                tool: 'call_remote_tool',
                label: 'codemap_trace',
                target: 'forge-mcp',
                arguments: {
                  server: 'forge-mcp',
                  tool: 'codemap_trace',
                  arguments: { service: 'bookings' },
                },
                canonicalKey: 'call_remote_tool:forge-mcp:codemap_trace:bookings',
              },
            ],
            results: [
              {
                callId: 'call-read-1',
                tool: 'read_data',
                canonicalKey: 'read_data:shop.deliveries',
                status: 'completed',
                content: '{"rows":[[42]]}',
                operation: {
                  operationId: 'op-committed-1',
                  details: {
                    kind: 'query',
                    label: 'read_data',
                    target: '`shop`.`deliveries`',
                    statement: 'SELECT COUNT(*) FROM `shop`.`deliveries` WHERE `status` = ?',
                    boundValues: [{ typeName: 'string', value: 'failed' }],
                    timeLimitSeconds: SAMPLE_READ_LIMIT_SECONDS,
                  },
                  terminal: { terminal: 'completed' },
                  metrics: makeOperationMetrics(),
                },
                reference: null,
                completeness: 'complete',
                intact: true,
              },
              {
                callId: 'call-denied-1',
                tool: 'read_data',
                canonicalKey: 'read_data:shop.secrets',
                status: 'denied',
                content: 'Status: denied.\nWrites are not permitted.',
                message: 'Writes are not permitted.',
                reference: null,
                completeness: 'complete',
                intact: false,
              },
              {
                callId: 'call-remote-1',
                tool: 'call_remote_tool',
                canonicalKey: 'call_remote_tool:forge-mcp:codemap_trace:bookings',
                status: 'completed',
                content: 'Bookings flow through the reservation service.',
                operation: {
                  operationId: 'op-committed-remote',
                  details: {
                    kind: 'remoteCall',
                    label: 'codemap_trace',
                    target: 'forge-mcp',
                    statement: null,
                    boundValues: [],
                    timeLimitSeconds: null,
                  },
                  terminal: { terminal: 'completed' },
                  metrics: NO_OPERATION_METRICS,
                },
                reference: null,
                completeness: 'complete',
                intact: true,
              },
            ],
          },
          {
            kind: 'assistantText',
            thinking: 'Summarizing the 42 failed deliveries.',
            text: 'There are 42 failed deliveries.',
          },
        ],
        readSummary: { successful: 1, limited: 0, unsuccessful: 1 },
      },
    ],
  },
})

export const COMMITTED_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-committed',
  title: 'Failed deliveries',
  transcript: {
    exchanges: [
      {
        question: 'Why are deliveries failing?',
        turns: [
          {
            kind: 'toolRound',
            interimText: 'Checking deliveries metadata.',
            calls: [
              {
                callId: 'call-1',
                tool: 'inspect_table',
                arguments: { database: 'shop', table: 'deliveries' },
                canonicalKey: 'inspect_table:shop.deliveries',
              },
            ],
            results: [
              {
                callId: 'call-1',
                tool: 'inspect_table',
                canonicalKey: 'inspect_table:shop.deliveries',
                status: 'completed',
                content: '{"columns":["id","status","reason"]}',
                reference: null,
                completeness: 'complete',
                intact: true,
              },
            ],
          },
          { kind: 'userNotice', text: 'Repeat skipped' },
          { kind: 'assistantText', text: 'Postal code checks account for most failures.' },
        ],
      },
    ],
  },
})

export const STREAMING_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: CHAT_1,
  title: 'Live question',
  activeTurn: TURN_1,
})

export const PENDING_REVIEW = APPROVAL_1_SNAPSHOT
export const REVIEW_OPERATION = makeOperationSnapshot({
  identity: PENDING_REVIEW.request.identity,
  state: { state: 'awaitingApproval' },
})
export const EARLIER_OPERATION = makeOperationSnapshot({
  operationId: 'op-done',
  identity: { ...REVIEW_OPERATION.identity, call: 'call-done' },
})
const READ_CALL = {
  tool: 'read_data',
  input: null,
  label: null,
  target: null,
  message: null,
  result: null,
}
export const LIVE_STREAMING_TURN: LiveTurn = {
  turnId: TURN_1,
  question: 'Count failures',
  phase: null,
  entries: [
    { kind: 'thinking', round: 1, text: 'Inspecting deliveries...' },
    { kind: 'text', round: 1, text: 'Drafting query' },
    {
      kind: 'tool',
      round: 1,
      call: { ...READ_CALL, callId: EARLIER_OPERATION.identity.call, state: 'completed' },
    },
    { kind: 'notice', round: 1, text: 'Hook check passed' },
    {
      kind: 'tool',
      round: 1,
      call: { ...READ_CALL, callId: REVIEW_OPERATION.identity.call, state: 'running' },
    },
  ],
}

export const REVIEW_RESOLVED = assistantEvent(1, {
  kind: 'approvalResolved',
  approvalId: PENDING_REVIEW.approvalId,
  resolution: 'approved',
})
export const REVIEW_FINISHED = assistantEvent(2, {
  kind: 'operationFinished',
  operationId: REVIEW_OPERATION.operationId,
  identity: REVIEW_OPERATION.identity,
  terminal: { terminal: 'completed' },
  metrics: makeOperationMetrics(),
})
export const NEXT_ROUND = assistantEvent(3, {
  kind: 'modelWaiting',
  round: 2,
  phase: 'investigating',
})
export const NEXT_THOUGHT = assistantEvent(4, {
  kind: 'thinkingDelta',
  round: 2,
  text: 'Checking totals',
})
export const ANSWER_TEXT = 'The total is 42.'
export const NEXT_ANSWER = assistantEvent(5, { kind: 'textDelta', round: 2, text: ANSWER_TEXT })
export const REVIEW_STATES = ['Completed', 'Awaiting approval']

const MIXED_READS = { successful: 2, limited: 1, unsuccessful: 1 }
export const MIXED_LABEL = 'Database reads: 2 successful (1 limited) · 1 unsuccessful'
export const FINISHED_ANSWER = assistantEvent(6, {
  kind: 'turnFinished',
  outcome: 'answered',
  finalRound: 2,
  roundLimit: 25,
  error: null,
  readSummary: MIXED_READS,
})

const OLDER_SUMMARY_RECORD: CompactionRecord = {
  mode: 'summarised',
  reason: 'budget',
  messagesBefore: 4,
  messagesAfter: 1,
}

export const OVERFLOW_SUMMARY_RECORD: CompactionRecord = {
  mode: 'summarised',
  reason: 'providerOverflow',
  messagesBefore: 6,
  messagesAfter: 2,
}

const TRIMMED_RECORD: CompactionRecord = {
  mode: 'trimmed',
  reason: 'budget',
  messagesBefore: 5,
  messagesAfter: 3,
}

export const COMPACTED_CHAT = makeChatSnapshot({
  summary: 'Earlier deliveries discussion',
  transcript: {
    exchanges: [
      {
        question: 'Explain the filter',
        turns: [{ kind: 'assistantText', text: 'It excludes pending deliveries.' }],
        readSummary: { successful: 0, limited: 0, unsuccessful: 0 },
        compaction: OLDER_SUMMARY_RECORD,
      },
      {
        question: 'Count failures',
        turns: [{ kind: 'assistantText', text: 'Neither request returned data.' }],
        readSummary: { successful: 0, limited: 0, unsuccessful: 2 },
      },
      {
        question: 'Check the total',
        turns: [{ kind: 'assistantText', text: ANSWER_TEXT }],
        readSummary: MIXED_READS,
        compaction: OVERFLOW_SUMMARY_RECORD,
      },
      {
        question: 'List the reasons',
        turns: [{ kind: 'assistantText', text: 'Only the first page is available.' }],
        readSummary: { successful: 1, limited: 1, unsuccessful: 0 },
        compaction: TRIMMED_RECORD,
      },
    ],
  },
})
export const COMPACTED_LABELS = [
  'No database read',
  'No successful database read (2 attempts)',
  MIXED_LABEL,
  'Database reads: 1 successful (1 limited)',
]

export const COMPACTED_MARKERS = [
  'Earlier messages summarised4 → 1 messages',
  'Earlier messages summarised6 → 2 messagesThe model rejected the request as too long.View summary',
  'Shortened without a summary5 → 3 messages' +
    'Older tool results were cut to one line and the oldest exchanges were dropped.',
]

export const MARKERS_WITH_LIVE_ENTRY = [
  COMPACTED_MARKERS[0],
  `${COMPACTED_MARKERS[1]}Earlier deliveries discussion`,
  COMPACTED_MARKERS[2],
  'Earlier messages summarised6 → 2 messagesThe model rejected the request as too long.',
]

export const SUMMARISING_TURN: LiveTurn = {
  turnId: TURN_1,
  question: 'Keep going',
  phase: 'summarising',
  entries: [],
}

export const TURN_END_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-turn-end',
  title: 'Memory review',
  transcript: {
    exchanges: [
      {
        question: 'How many bookings yesterday?',
        turns: [{ kind: 'assistantText', text: 'There were 12 bookings.' }],
        turnEnd: {
          hook: 'memory_review',
          tool: 'memory_review',
          callId: 'mr-1',
          payload: '{"event":"turnEnd","review":"memory","writeLimit":3}',
          calls: [
            {
              callId: 'save-1',
              tool: 'save_memory',
              arguments: {
                type: 'domain',
                summary: 'Itinerary holds bookings',
                content: 'Use sykes_reservations.itinerary.',
              },
              canonicalKey: null,
            },
            {
              callId: 'bad-1',
              tool: 'search_schema',
              arguments: { query: 'bookings' },
              canonicalKey: null,
            },
          ],
          results: [
            {
              callId: 'save-1',
              tool: 'save_memory',
              canonicalKey: null,
              status: 'completed',
              content: '{"saved":true,"id":42}',
              reference: null,
              completeness: 'complete',
              intact: true,
            },
            {
              callId: 'bad-1',
              tool: 'search_schema',
              canonicalKey: null,
              status: 'denied',
              content: 'Only memory writes allowed.',
              message: 'Only memory writes allowed.',
              reference: null,
              completeness: 'complete',
              intact: false,
            },
          ],
          ack: 'Memory review complete.',
        },
        readSummary: { successful: 1, limited: 0, unsuccessful: 0 },
      },
      {
        question: 'thanks!',
        turns: [{ kind: 'assistantText', text: 'You are welcome.' }],
        turnEnd: {
          hook: 'memory_review',
          tool: 'memory_review',
          callId: 'mr-2',
          payload: '{"event":"turnEnd","review":"memory","writeLimit":3}',
          calls: [],
          results: [],
          ack: 'NONE',
        },
      },
    ],
  },
})

export const REVIEWING_MEMORIES_TURN: LiveTurn = {
  turnId: 'turn-reviewing',
  question: 'One more?',
  phase: 'reviewingMemories',
  entries: [{ kind: 'text', round: 1, text: 'Live answer.' }],
}
