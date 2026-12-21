import type {
  AccessDefaults,
  ApprovalRequest,
  ChatContext,
  McpServerSnapshot,
  OperationMetrics,
  RecordedResult,
} from '../../lib/ai-commands'

export interface PlaywrightAssistantToolStep {
  callId: string
  tool: string
  input: Record<string, unknown>
  target: string | null
  result: RecordedResult | null
  resultContent: string
}

export interface PlaywrightAiChatFixture {
  connectionLabel: string
  responseText: string
  thinkingText: string
  errorMessage: string
  defaults: AccessDefaults
  schemaStep: PlaywrightAssistantToolStep
  readStep: PlaywrightAssistantToolStep
  timedOutReadStep: PlaywrightAssistantToolStep
  extensionReadStep: PlaywrightAssistantToolStep
  documentStep: PlaywrightAssistantToolStep
  remoteStep: PlaywrightAssistantToolStep
  remoteToolName: string
  searchStep: PlaywrightAssistantToolStep
  detailStep: PlaywrightAssistantToolStep
  approval: Omit<ApprovalRequest, 'identity'>
  extensionApproval: Omit<ApprovalRequest, 'identity'>
  readTimeLimitSeconds: number
  readMetrics: OperationMetrics
  timedOutMetrics: OperationMetrics
  extensionMetrics: OperationMetrics
  rejectedMetrics: OperationMetrics
  stoppedMetrics: OperationMetrics
  readAnswer: string
  rejectedAnswer: string
  answerContext: ChatContext
  signInError: string
  mcpServers: McpServerSnapshot[]
}

const HANDBOOK_EXCERPT =
  'Delivery service reference\nEdition 4 · Carrier exceptions\nA01  Missing label\nA02  Unreadable barcode'

const READ_TIME_LIMIT_SECONDS = 60
const EXTENSION_TIME_LIMIT_SECONDS = 300
const EXTENSION_REASON = 'Grouping the failed deliveries took longer than the first limit.'
const READ_STEP: PlaywrightAssistantToolStep = {
  callId: 'call-read',
  tool: 'read_data',
  input: { sources: [{ database: 'shop', table: 'deliveries' }] },
  target: '`shop`.`deliveries`',
  result: null,
  resultContent: '{"rows":[["Postal code",96],["Barcode",39],["Label",15]]}',
}

const READ_APPROVAL: Omit<ApprovalRequest, 'identity'> = {
  target: '`shop`.`deliveries`',
  statement:
    'SELECT s0.`reason` AS `reason`, COUNT(*) AS `failures`\nFROM `shop`.`deliveries` AS s0\nWHERE s0.`status` = ?\nGROUP BY s0.`reason`\nORDER BY `failures` DESC\nLIMIT 100',
  boundValues: [{ typeName: 'string', value: 'failed' }],
  limits: '1000 rows · 64 KiB · 1 min',
  extension: null,
}

export const AI_CHAT_FIXTURE: PlaywrightAiChatFixture = {
  connectionLabel: 'Commerce',
  answerContext: {
    usage: {
      inputTokens: 13800,
      summaryPointTokens: 28672,
      replyReserveTokens: 4096,
      contextWindowTokens: 32768,
      estimated: false,
    },
    compaction: null,
  },
  responseText:
    "Here's a query to help you:\n\n```sql\nSELECT * FROM users WHERE active = 1;\n```\n\nThis query filters for active users.",
  thinkingText: 'Checking which tables describe deliveries...',
  errorMessage: 'Connection refused: unable to reach AI endpoint',
  defaults: { allowSelect: false, requireApproval: true },
  schemaStep: {
    callId: 'call-inspect',
    tool: 'inspect_table',
    input: { database: 'shop', table: 'deliveries' },
    target: 'shop.deliveries',
    result: null,
    resultContent: '{"columns":["id","status","reason"]}',
  },
  searchStep: {
    callId: 'call-search-delivery',
    tool: 'search_schema',
    input: { query: 'delivery failures' },
    target: null,
    result: null,
    resultContent: '{"tables":["shop.deliveries","shop.delivery_errors"]}',
  },
  detailStep: {
    callId: 'call-inspect-errors',
    tool: 'inspect_table',
    input: { database: 'shop', table: 'delivery_errors' },
    target: 'shop.delivery_errors',
    result: null,
    resultContent: '{"columns":["id","delivery_id","code"]}',
  },
  readStep: READ_STEP,
  timedOutReadStep: {
    ...READ_STEP,
    callId: 'call-read-timed-out',
    resultContent:
      'Read timed out after 1 min with no rows returned. You may retry this same read once with a 5 min limit. The user must approve it. If it is declined or fails, narrow the filters or date range, or report the result as incomplete.',
  },
  extensionReadStep: {
    ...READ_STEP,
    callId: 'call-read-extension',
    input: { ...READ_STEP.input, longerLimit: { reason: EXTENSION_REASON } },
  },
  documentStep: {
    callId: 'call-document',
    tool: 'handbook_read_document',
    input: { document: 'delivery-codes' },
    target: null,
    result: {
      source: { tool: 'handbook_read_document', label: 'Delivery codes' },
      form: 'stored',
      reference: 'res_00000000000000000000000000000001',
      inlineText: null,
      preview: HANDBOOK_EXCERPT,
      observedBytes: 188416,
      retainedBytes: 188416,
      completeness: 'complete',
      truncated: false,
      message: null,
    },
    resultContent: HANDBOOK_EXCERPT,
  },
  remoteStep: {
    callId: 'call-remote',
    tool: 'call_remote_tool',
    input: { server: 'Operations handbook', tool: 'search_documents', arguments: {} },
    target: 'Operations handbook',
    result: null,
    resultContent: '',
  },
  remoteToolName: 'search_documents',
  approval: READ_APPROVAL,
  extensionApproval: {
    ...READ_APPROVAL,
    limits: 'Up to 5 min (was 1 min) · 1000 rows · 64 KiB',
    extension: {
      timedOutAfterSeconds: READ_TIME_LIMIT_SECONDS,
      requestedSeconds: EXTENSION_TIME_LIMIT_SECONDS,
      reason: EXTENSION_REASON,
    },
  },
  readTimeLimitSeconds: READ_TIME_LIMIT_SECONDS,
  readMetrics: { rows: { returned: 3, more: false }, elapsedMs: 420 },
  timedOutMetrics: { rows: null, elapsedMs: 60588 },
  extensionMetrics: { rows: { returned: 3, more: false }, elapsedMs: 74000 },
  rejectedMetrics: { rows: null, elapsedMs: null },
  stoppedMetrics: { rows: null, elapsedMs: 1800 },
  readAnswer: 'Postal code checks account for **64% of failures**. The carrier rejected 96 of 150.',
  rejectedAnswer: 'I did not read any rows because the query was rejected.',
  signInError: 'The MCP authorization request was denied.',
  mcpServers: [
    {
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
        { name: 'create_note', description: 'Add a note to the handbook', enabled: false },
      ],
      error: null,
    },
  ],
}
