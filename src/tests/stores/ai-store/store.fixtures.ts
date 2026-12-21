import type {
  AccessDefaults,
  ActivitySnapshot,
  ApprovalSnapshot,
  AssistantEvent,
  ChatAccessSnapshot,
  ChatContext,
  ChatSnapshot,
  CompactionRecord,
  OperationSnapshot,
  RecordedResult,
  SessionSnapshot,
} from '../../../lib/ai-commands'
import { EMPTY_CHAT_CONTEXT } from '../../../lib/ai-commands'
import type { AttachedSelection } from '../../../stores/ai-store/sessions'
import { SAMPLE_READ_LIMIT_SECONDS } from '../../helpers/ai-test-utils'

export const CONN_A = 'conn-a'
export const CONN_B = 'conn-b'
export const SESSION_A = 'session-a'
export const SESSION_B = 'session-b'
export const CHAT_1 = 'chat-1'
export const CHAT_2 = 'chat-2'
export const CHAT_B1 = 'chat-b1'
export const TURN_1 = 'turn-1'
export const CALL_1 = 'call-1'
export const OP_1 = 'op-1'
export const OP_2 = 'op-2'
export const APPROVAL_1 = 'approval-1'
export const APPROVAL_2 = 'approval-2'
export const TAB_1 = 'tab-1'
export const TAB_2 = 'tab-2'
export const CUSTOM_PANE_WIDTH = 512
export const RESTORED_PANE_WIDTH = 460
export const DEBOUNCE_MS = 600
export const SEQUENCE_FIVE = 5
export const SEQUENCE_SIX = 6
export const SEQUENCE_TEN = 10

export const DEFAULT_DEFAULTS: AccessDefaults = {
  allowSelect: false,
  requireApproval: true,
}

export const SELECT_ON_DEFAULTS: AccessDefaults = {
  allowSelect: true,
  requireApproval: true,
}

export const INHERITED_ACCESS: ChatAccessSnapshot = {
  overrides: { allowSelect: 'inherit', requireApproval: 'inherit' },
  defaults: DEFAULT_DEFAULTS,
  effective: { schemaInspection: true, allowSelect: false, requireApproval: true },
  revision: { global: 1, chat: 1 },
}

export const SELECT_ON_ACCESS: ChatAccessSnapshot = {
  overrides: { allowSelect: 'on', requireApproval: 'inherit' },
  defaults: DEFAULT_DEFAULTS,
  effective: { schemaInspection: true, allowSelect: true, requireApproval: true },
  revision: { global: 1, chat: 2 },
}

export const AUTO_READ_ACCESS: ChatAccessSnapshot = {
  overrides: { allowSelect: 'on', requireApproval: 'off' },
  defaults: DEFAULT_DEFAULTS,
  effective: { schemaInspection: true, allowSelect: true, requireApproval: false },
  revision: { global: 1, chat: 3 },
}

export const CHAT_1_SNAPSHOT: ChatSnapshot = {
  chat: CHAT_1,
  title: 'Failed deliveries',
  createdAt: '2026-12-14T10:00:00.000000+00:00',
  access: INHERITED_ACCESS,
  activeTurn: null,
  attachment: null,
  transcript: { exchanges: [] },
  summary: null,
  context: EMPTY_CHAT_CONTEXT,
  results: [],
}

export const CHAT_2_SNAPSHOT: ChatSnapshot = {
  ...CHAT_1_SNAPSHOT,
  chat: CHAT_2,
  title: 'Order volume',
}

export const CHAT_B1_SNAPSHOT: ChatSnapshot = {
  ...CHAT_1_SNAPSHOT,
  chat: CHAT_B1,
  title: 'Billing latency',
}

export const APPROVAL_1_SNAPSHOT: ApprovalSnapshot = {
  approvalId: APPROVAL_1,
  fingerprint: 'fp-1',
  request: {
    identity: {
      session: SESSION_A,
      connectionId: CONN_A,
      chat: CHAT_1,
      turn: TURN_1,
      call: CALL_1,
      poolGeneration: 1,
    },
    target: '`shop`.`deliveries`',
    statement: 'SELECT `id` FROM `shop`.`deliveries` WHERE `status` = ? LIMIT 100',
    boundValues: [{ typeName: 'string', value: 'failed' }],
    limits: '100 rows · 64 KiB · 1 min',
    extension: null,
  },
}

export const APPROVAL_B_SNAPSHOT: ApprovalSnapshot = {
  approvalId: APPROVAL_2,
  fingerprint: 'fp-2',
  request: {
    identity: {
      session: SESSION_B,
      connectionId: CONN_B,
      chat: CHAT_B1,
      turn: 'turn-b1',
      call: 'call-b1',
      poolGeneration: 1,
    },
    target: '`billing`.`invoices`',
    statement: 'SELECT `id` FROM `billing`.`invoices` LIMIT 100',
    boundValues: [],
    limits: '100 rows · 64 KiB · 1 min',
    extension: null,
  },
}

export const OPERATION_1_SNAPSHOT: OperationSnapshot = {
  operationId: OP_1,
  identity: APPROVAL_1_SNAPSHOT.request.identity,
  details: {
    kind: 'query',
    label: 'Read deliveries',
    target: '`shop`.`deliveries`',
    statement: APPROVAL_1_SNAPSHOT.request.statement,
    boundValues: APPROVAL_1_SNAPSHOT.request.boundValues,
    timeLimitSeconds: SAMPLE_READ_LIMIT_SECONDS,
  },
  state: { state: 'running' },
}

export const OPERATION_B_SNAPSHOT: OperationSnapshot = {
  operationId: OP_2,
  identity: {
    session: SESSION_B,
    connectionId: CONN_B,
    chat: CHAT_B1,
    turn: 'turn-b1',
    call: 'call-b2',
    poolGeneration: 1,
  },
  details: {
    kind: 'query',
    label: 'Read invoices',
    target: '`billing`.`invoices`',
    statement: 'SELECT `id` FROM `billing`.`invoices` LIMIT 100',
    boundValues: [],
    timeLimitSeconds: SAMPLE_READ_LIMIT_SECONDS,
  },
  state: { state: 'queued', position: 2 },
}

export const SESSION_A_SNAPSHOT: SessionSnapshot = {
  session: SESSION_A,
  info: { connectionId: CONN_A, profileId: 'prof-a', label: 'Commerce' },
  lastSequence: 4,
  chats: [CHAT_1_SNAPSHOT, CHAT_2_SNAPSHOT],
  pendingApprovals: [APPROVAL_1_SNAPSHOT],
  operations: [OPERATION_1_SNAPSHOT],
}

export const SESSION_B_SNAPSHOT: SessionSnapshot = {
  session: SESSION_B,
  info: { connectionId: CONN_B, profileId: 'prof-b', label: 'Billing' },
  lastSequence: 4,
  chats: [CHAT_B1_SNAPSHOT],
  pendingApprovals: [APPROVAL_B_SNAPSHOT],
  operations: [OPERATION_B_SNAPSHOT],
}

export const RECORDED_RESULT_FIXTURE: RecordedResult = {
  source: { tool: 'handbook_read_document', label: 'Delivery codes' },
  form: 'stored',
  reference: 'res_00000000000000000000000000000001',
  inlineText: null,
  preview: 'D17 Postal code not verified',
  observedBytes: 188416,
  retainedBytes: 188416,
  completeness: 'complete',
  truncated: false,
  message: null,
}

export const ACTIVITY_SNAPSHOT_FIXTURE: ActivitySnapshot = {
  lastSequence: 6,
  sessions: [
    {
      session: SESSION_A,
      info: SESSION_A_SNAPSHOT.info,
      chats: [{ chat: CHAT_1, title: 'Failed deliveries', activeTurn: TURN_1 }],
    },
    {
      session: SESSION_B,
      info: SESSION_B_SNAPSHOT.info,
      chats: [{ chat: CHAT_B1, title: 'Billing latency', activeTurn: null }],
    },
  ],
  pendingApprovals: [APPROVAL_1_SNAPSHOT, APPROVAL_B_SNAPSHOT],
  operations: [OPERATION_1_SNAPSHOT, OPERATION_B_SNAPSHOT],
}

export const ATTACHED_SELECTION_FIXTURE: AttachedSelection = {
  tabId: TAB_1,
  sql: 'SELECT * FROM users',
  range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 20 },
}

export const UPDATED_SELECTION_FIXTURE: AttachedSelection = {
  tabId: TAB_1,
  sql: 'SELECT id, email FROM users',
  range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 28 },
}

export function assistantEvent(
  sequence: number,
  payload: AssistantEvent['payload'],
  overrides?: Partial<Omit<AssistantEvent, 'sequence' | 'payload'>>
): AssistantEvent {
  return {
    sequence: sequence,
    session: SESSION_A,
    chat: CHAT_1,
    turn: TURN_1,
    payload: payload,
    ...overrides,
  }
}

export const SUMMARISED_RECORD: CompactionRecord = {
  mode: 'summarised',
  reason: 'providerOverflow',
  messagesBefore: 5,
  messagesAfter: 1,
}

export const REPORTED_CONTEXT: ChatContext = {
  usage: {
    inputTokens: 1200,
    summaryPointTokens: 28672,
    replyReserveTokens: 4096,
    contextWindowTokens: 32768,
    estimated: false,
  },
  compaction: SUMMARISED_RECORD,
}

export const SKILL_INVOCATION_FIXTURE = {
  callId: 'call-skill-1',
  name: 'check-naming',
  scope: { scope: 'connection' as const, ownerLabel: 'Commerce' },
  content: 'Flag plural table names.',
}
