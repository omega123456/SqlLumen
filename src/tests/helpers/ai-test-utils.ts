import type {
  AccessDefaults,
  AccessOverrides,
  ApprovalSnapshot,
  CallIdentity,
  ChatAccessSnapshot,
  ChatSnapshot,
  McpServerSnapshot,
  OperationMetrics,
  OperationSnapshot,
  RecordedResult,
  SessionSnapshot,
} from '../../lib/ai-commands'
import { EMPTY_CHAT_CONTEXT } from '../../lib/ai-commands'
import { applySnapshot, type AttachedSelection } from '../../stores/ai-store/sessions'

export const DEFAULT_ACCESS_DEFAULTS: AccessDefaults = {
  allowSelect: false,
  requireApproval: true,
}

export const DEFAULT_ACCESS_OVERRIDES: AccessOverrides = {
  allowSelect: 'inherit',
  requireApproval: 'inherit',
}

const SAMPLE_STORED_BYTES = 188416
const SAMPLE_SQL_END_COLUMN = 20
const SAMPLE_RETURNED_ROWS = 7
const SAMPLE_ELAPSED_MS = 400
export const SAMPLE_READ_LIMIT_SECONDS = 60

function effectiveAccessValue(setting: AccessOverrides['allowSelect'], fallback: boolean): boolean {
  if (setting === 'inherit') return fallback
  return setting === 'on'
}

export function makeAccessSnapshot(overrides?: Partial<ChatAccessSnapshot>): ChatAccessSnapshot {
  const nextOverrides = overrides?.overrides ?? DEFAULT_ACCESS_OVERRIDES
  const nextDefaults = overrides?.defaults ?? DEFAULT_ACCESS_DEFAULTS
  return {
    overrides: nextOverrides,
    defaults: nextDefaults,
    effective: overrides?.effective ?? {
      schemaInspection: true,
      allowSelect: effectiveAccessValue(nextOverrides.allowSelect, nextDefaults.allowSelect),
      requireApproval: effectiveAccessValue(
        nextOverrides.requireApproval,
        nextDefaults.requireApproval
      ),
    },
    revision: overrides?.revision ?? { global: 1, chat: 1 },
  }
}

export function makeChatSnapshot(overrides?: Partial<ChatSnapshot>): ChatSnapshot {
  return {
    chat: 'chat-1',
    title: 'New chat',
    createdAt: '2026-12-14T10:00:00.000000+00:00',
    access: makeAccessSnapshot(),
    activeTurn: null,
    attachment: null,
    transcript: { exchanges: [] },
    summary: null,
    context: EMPTY_CHAT_CONTEXT,
    results: [],
    ...overrides,
  }
}

export function makeSessionSnapshot(overrides?: Partial<SessionSnapshot>): SessionSnapshot {
  return {
    session: 'session-1',
    info: {
      connectionId: 'conn-1',
      profileId: 'profile-1',
      label: 'Commerce',
    },
    lastSequence: 1,
    chats: [makeChatSnapshot()],
    pendingApprovals: [],
    operations: [],
    ...overrides,
  }
}

export function makeCallIdentity(overrides?: Partial<CallIdentity>): CallIdentity {
  return {
    session: 'session-1',
    connectionId: 'conn-1',
    chat: 'chat-1',
    turn: 'turn-1',
    call: 'call-1',
    poolGeneration: 1,
    ...overrides,
  }
}

export function makeApprovalSnapshot(overrides?: Partial<ApprovalSnapshot>): ApprovalSnapshot {
  return {
    approvalId: 'approval-1',
    fingerprint: 'fp-1',
    request: {
      identity: makeCallIdentity(),
      target: '`shop`.`deliveries`',
      statement: 'SELECT `id`, `status` FROM `shop`.`deliveries` WHERE `status` = ? LIMIT 100',
      boundValues: [{ typeName: 'string', value: 'failed' }],
      limits: '100 rows · 64 KiB · 1 min',
      extension: null,
    },
    ...overrides,
  }
}

export function makeOperationSnapshot(overrides?: Partial<OperationSnapshot>): OperationSnapshot {
  return {
    operationId: 'op-1',
    identity: makeCallIdentity(),
    details: {
      kind: 'query',
      label: 'Read deliveries',
      target: '`shop`.`deliveries`',
      statement: 'SELECT `id`, `status` FROM `shop`.`deliveries` WHERE `status` = ? LIMIT 100',
      boundValues: [{ typeName: 'string', value: 'failed' }],
      timeLimitSeconds: SAMPLE_READ_LIMIT_SECONDS,
    },
    state: { state: 'running' },
    ...overrides,
  }
}

export const NO_OPERATION_METRICS: OperationMetrics = { rows: null, elapsedMs: null }

export function makeOperationMetrics(overrides?: Partial<OperationMetrics>): OperationMetrics {
  return {
    rows: { returned: SAMPLE_RETURNED_ROWS, more: false },
    elapsedMs: SAMPLE_ELAPSED_MS,
    ...overrides,
  }
}

export function makeRecordedResult(overrides?: Partial<RecordedResult>): RecordedResult {
  return {
    source: { tool: 'handbook_read_document', label: 'Delivery codes' },
    form: 'stored',
    reference: 'res_00000000000000000000000000000001',
    inlineText: null,
    preview: 'A01 Missing label\nA02 Unreadable barcode',
    observedBytes: SAMPLE_STORED_BYTES,
    retainedBytes: SAMPLE_STORED_BYTES,
    completeness: 'complete',
    truncated: false,
    message: null,
    ...overrides,
  }
}

export function makeMcpServerSnapshot(overrides?: Partial<McpServerSnapshot>): McpServerSnapshot {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    destination: {
      name: 'Operations handbook',
      endpoint: 'https://docs.example.org/mcp',
      authentication: { kind: 'oAuth', issuer: null, clientId: null },
    },
    enabled: true,
    hasCredential: true,
    connected: true,
    tools: [
      { name: 'search_documents', description: 'Find matching handbook entries', enabled: true },
      { name: 'read_document', description: 'Retrieve a full document', enabled: true },
    ],
    error: null,
    ...overrides,
  }
}

export function makeAttachedSelection(overrides?: Partial<AttachedSelection>): AttachedSelection {
  return {
    tabId: 'tab-1',
    sql: 'SELECT * FROM users',
    range: {
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: 1,
      endColumn: SAMPLE_SQL_END_COLUMN,
    },
    ...overrides,
  }
}

export function seedConnectionSession(
  connectionId: string,
  overrides?: Partial<SessionSnapshot>
): SessionSnapshot {
  const snapshot = makeSessionSnapshot({
    session: `session-${connectionId}`,
    info: {
      connectionId: connectionId,
      profileId: `profile-${connectionId}`,
      label: 'Commerce',
    },
    ...overrides,
  })
  applySnapshot({ connectionId: connectionId, snapshot: snapshot })
  return snapshot
}
