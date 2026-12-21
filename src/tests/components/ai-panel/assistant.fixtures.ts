import type {
  ActivitySnapshot,
  ApprovalSnapshot,
  ChatAccessSnapshot,
  ChatSnapshot,
  OperationSnapshot,
  RecordedResult,
  SessionSnapshot,
} from '../../../lib/ai-commands'
import type { EvidenceItem } from '../../../components/ai-panel/tool-evidence-model'
import {
  makeAccessSnapshot,
  makeApprovalSnapshot,
  makeChatSnapshot,
  makeOperationSnapshot,
  makeRecordedResult,
  makeSessionSnapshot,
  SAMPLE_READ_LIMIT_SECONDS,
} from '../../helpers/ai-test-utils'

export const TEST_CONN = 'conn-1'
export const TEST_CONN_TWO = 'conn-2'
export const TEST_SESSION = 'session-conn-1'

export const FIRST_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-1',
  title: 'Failed deliveries',
})

export const SECOND_CHAT: ChatSnapshot = makeChatSnapshot({
  chat: 'chat-2',
  title: 'Order volume',
})

export const TWO_CHAT_SESSION: SessionSnapshot = makeSessionSnapshot({
  session: TEST_SESSION,
  info: { connectionId: TEST_CONN, profileId: 'prof-1', label: 'Commerce' },
  chats: [FIRST_CHAT, SECOND_CHAT],
})

export const DEFAULT_CHAT_ACCESS: ChatAccessSnapshot = makeAccessSnapshot()

export const SELECT_ON_CHAT_ACCESS: ChatAccessSnapshot = makeAccessSnapshot({
  overrides: { allowSelect: 'on', requireApproval: 'inherit' },
})

export const AUTO_READ_CHAT_ACCESS: ChatAccessSnapshot = makeAccessSnapshot({
  overrides: { allowSelect: 'on', requireApproval: 'off' },
})

export const PENDING_APPROVAL: ApprovalSnapshot = makeApprovalSnapshot({
  approvalId: 'approval-review',
  request: {
    identity: {
      session: TEST_SESSION,
      connectionId: TEST_CONN,
      chat: FIRST_CHAT.chat,
      turn: 'turn-1',
      call: 'call-read',
      poolGeneration: 1,
    },
    target: '`shop`.`deliveries`',
    statement: 'SELECT `reason`, COUNT(*) FROM `shop`.`deliveries` WHERE `status` = ? LIMIT 100',
    boundValues: [{ typeName: 'string', value: 'failed' }],
    limits: '100 rows · 64 KiB · 1 min',
    extension: null,
  },
})

export const LONG_READ_LIMIT_SECONDS = 300
export const EXTENSION_REASON = 'The query groups deliveries across the whole table.'
export const EXTENSION_APPROVAL: ApprovalSnapshot = {
  ...PENDING_APPROVAL,
  request: {
    ...PENDING_APPROVAL.request,
    extension: {
      timedOutAfterSeconds: SAMPLE_READ_LIMIT_SECONDS,
      requestedSeconds: LONG_READ_LIMIT_SECONDS,
      reason: EXTENSION_REASON,
    },
    limits: 'Up to 5 min (was 1 min) · 100 rows · 64 KiB',
  },
}

export const RUNNING_OPERATION: OperationSnapshot = makeOperationSnapshot({
  operationId: 'op-running',
  identity: PENDING_APPROVAL.request.identity,
  details: {
    kind: 'query',
    label: 'Read deliveries',
    target: '`shop`.`deliveries`',
    statement: PENDING_APPROVAL.request.statement,
    boundValues: PENDING_APPROVAL.request.boundValues,
    timeLimitSeconds: SAMPLE_READ_LIMIT_SECONDS,
  },
  state: { state: 'running' },
})

export const REMOTE_RUNNING_OPERATION: OperationSnapshot = {
  ...RUNNING_OPERATION,
  operationId: 'op-remote',
  details: {
    kind: 'remoteCall',
    label: 'codemap_trace',
    target: 'forge-mcp',
    statement: null,
    boundValues: [],
    timeLimitSeconds: null,
  },
}

export const QUEUED_OPERATION: OperationSnapshot = {
  ...RUNNING_OPERATION,
  operationId: 'op-queued',
  state: { state: 'queued', position: 2 },
}

export const STOP_FAILED_OPERATION: OperationSnapshot = {
  ...RUNNING_OPERATION,
  operationId: 'op-stop-failed',
  state: { state: 'stopFailed', message: 'Control checkout timed out' },
}

export const STOPPING_OPERATION: OperationSnapshot = {
  ...RUNNING_OPERATION,
  operationId: 'op-stopping',
  state: { state: 'stopping' },
}

export const ACTIVITY_FEED: ActivitySnapshot = {
  lastSequence: 5,
  sessions: [
    {
      session: TEST_SESSION,
      info: { connectionId: TEST_CONN, profileId: 'prof-1', label: 'Commerce' },
      chats: [{ chat: FIRST_CHAT.chat, title: FIRST_CHAT.title, activeTurn: 'turn-1' }],
    },
  ],
  pendingApprovals: [PENDING_APPROVAL],
  operations: [RUNNING_OPERATION],
}

const LARGE_HANDBOOK_RESULT: RecordedResult = makeRecordedResult({
  preview: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6\nLine 7',
  truncated: true,
  completeness: 'incomplete',
  message: 'Retained longest prefix within storage limit.',
})

export const HANDBOOK_EVIDENCE: EvidenceItem = {
  callId: 'call-doc',
  tool: 'handbook_read_document',
  label: null,
  target: null,
  input: { document: 'delivery-codes' },
  state: 'completed',
  message: null,
  result: LARGE_HANDBOOK_RESULT,
}

export const LINE_READ_EVIDENCE: EvidenceItem = {
  callId: 'call-lines',
  tool: 'result_read_lines',
  label: null,
  target: null,
  input: {
    ranges: [
      { start_line: 418, end_line: 426 },
      { start_line: 900, end_line: 905 },
    ],
  },
  state: 'completed',
  message: null,
  result: null,
}

export const HANDBOOK_TOOL_DESCRIPTION = 'Used handbook_read_document'

export const DENIED_READ_EVIDENCE: EvidenceItem = {
  callId: 'call-denied',
  tool: 'read_data',
  label: null,
  target: null,
  input: {},
  state: 'denied',
  message: 'Writes are never allowed',
  result: null,
}

export const COMPLETED_REMOTE_EVIDENCE: EvidenceItem = {
  callId: 'call-remote-ok',
  tool: 'call_remote_tool',
  label: 'codemap_route',
  target: 'forge-mcp',
  input: { server: 'forge-mcp', tool: 'codemap_route', arguments: { path: '/bookings' } },
  state: 'completed',
  message: null,
  result: null,
}

export const DENIED_REMOTE_EVIDENCE: EvidenceItem = {
  callId: 'call-remote-denied',
  tool: 'call_remote_tool',
  label: null,
  target: null,
  input: { server: 'forge-mcp', tool: 'codemap_route', arguments: {} },
  state: 'denied',
  message: 'The arguments do not match the current MCP schema.',
  result: null,
}

export const MALFORMED_REMOTE_EVIDENCE: EvidenceItem = {
  callId: 'call-remote-malformed',
  tool: 'call_remote_tool',
  label: null,
  target: null,
  input: {},
  state: 'denied',
  message: 'The arguments do not match the current MCP schema.',
  result: null,
}

export const RUNNING_REMOTE_EVIDENCE: EvidenceItem = {
  callId: 'call-remote-running',
  tool: 'call_remote_tool',
  label: 'codemap_trace',
  target: 'forge-mcp',
  input: { server: 'forge-mcp', tool: 'codemap_trace', arguments: { path: '/bookings' } },
  state: 'running',
  message: null,
  result: null,
}

export const REMOTE_STOP_FAILED_MESSAGE = 'The server did not confirm the stop'

export const LIVE_CALL_TEXT = {
  description: 'Used codemap_trace on forge-mcp…',
  oneSecond: ' · 1 s',
  nextUp: '· queued, next up',
  secondInLine: '· queued, position 2',
  stop: 'Stop codemap_trace',
  cancel: 'Cancel codemap_trace',
  retry: 'Try stop again codemap_trace',
  stopping: 'Stopping…',
  stoppingAnnouncement: 'Stopping codemap_trace',
  stopFailedLine: `Stop failed · ${REMOTE_STOP_FAILED_MESSAGE}`,
  stopFailedAnnouncement: `Stop failed: ${REMOTE_STOP_FAILED_MESSAGE}`,
  failedRow: 'Used codemap_trace on forge-mcp · failed: Upstream error',
  stoppedRow: 'Used codemap_trace on forge-mcp · stopped',
}
