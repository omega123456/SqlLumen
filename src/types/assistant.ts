import type { ChatKeyRequest } from '../lib/ipc/requests'
import type { MemoryScope, MemoryType } from '../lib/ai-memory-commands'
import type { InstructionsUpdate, SkillInvocation } from './assistant-instructions'

export type * from './assistant-instructions'

export interface AiModelInfo {
  id: string
  name?: string
  category: string
}

export type AccessSetting = 'inherit' | 'on' | 'off'

export type ReasoningLevel = 'none' | 'low' | 'medium' | 'high' | 'xhigh'

export interface AccessOverrides {
  allowSelect: AccessSetting
  requireApproval: AccessSetting
}

export interface AccessDefaults {
  allowSelect: boolean
  requireApproval: boolean
}

export interface EffectivePermissions {
  schemaInspection: boolean
  allowSelect: boolean
  requireApproval: boolean
}

export interface PermissionRevision {
  global: number
  chat: number
}

export interface ChatAccessSnapshot {
  overrides: AccessOverrides
  defaults: AccessDefaults
  effective: EffectivePermissions
  revision: PermissionRevision
}

export type ToolStatus =
  | 'completed'
  | 'failed'
  | 'denied'
  | 'rejected'
  | 'cancelled'
  | 'timedOut'
  | 'invalidated'
  | 'unavailable'

export type Completeness = 'complete' | 'incomplete' | 'unknown'

export type RetainedForm = 'inline' | 'stored' | 'storageFull' | 'unavailable'

export interface ResultSource {
  tool: string
  label: string | null
}

export interface RecordedResult {
  source: ResultSource
  form: RetainedForm
  reference: string | null
  inlineText: string | null
  preview: string
  observedBytes: number | null
  retainedBytes: number
  completeness: Completeness
  truncated: boolean
  message: string | null
}

export interface ToolCallRecord {
  callId: string
  tool: string
  label?: string
  target?: string
  arguments: unknown
  canonicalKey: string | null
}

export interface ToolResultRecord {
  callId: string
  tool: string
  canonicalKey: string | null
  status: ToolStatus
  content: string
  message?: string | null
  operation?: OperationRecord | null
  reference: string | null
  completeness: Completeness
  intact: boolean
}

export type TranscriptTurn =
  | {
      kind: 'toolRound'
      thinking?: string | null
      interimText: string | null
      calls: ToolCallRecord[]
      results: ToolResultRecord[]
    }
  | { kind: 'assistantText'; thinking?: string | null; text: string }
  | { kind: 'userNotice'; text: string }

export interface ReadSummary {
  successful: number
  limited: number
  unsuccessful: number
}

export type CompactionMode = 'summarised' | 'trimmed' | 'failed'

export type CompactionReason = 'budget' | 'providerOverflow'

export interface CompactionRecord {
  mode: CompactionMode
  reason: CompactionReason
  messagesBefore: number
  messagesAfter: number
}

export interface ContextUsage {
  inputTokens: number
  summaryPointTokens: number
  replyReserveTokens: number
  contextWindowTokens: number
  estimated: boolean
}

export interface ChatContext {
  usage: ContextUsage | null
  compaction: CompactionRecord | null
}

export interface RecalledMemory {
  id: number
  scope: MemoryScope
  memoryType: MemoryType
  summary: string
  content: string
  updatedAt: number
}

export interface RecalledMemoriesReading {
  callId: string
  memories: RecalledMemory[]
  content: string
}

export interface TurnEndRecord {
  hook: string
  tool: string
  callId: string
  payload: string
  calls: ToolCallRecord[]
  results: ToolResultRecord[]
  ack: string
}

export interface Exchange {
  readSummary?: ReadSummary
  question: string
  skill?: SkillInvocation
  instructionsUpdate?: InstructionsUpdate
  recalledMemories?: RecalledMemoriesReading
  turns: TranscriptTurn[]
  turnEnd?: TurnEndRecord
  compaction?: CompactionRecord
}

export interface Transcript {
  exchanges: Exchange[]
}

export interface StoredResultSummary {
  reference: string
  source: ResultSource
  retainedBytes: number
  observedBytes: number | null
  completeness: Completeness
  truncated: boolean
  lineCount: number
}

export interface AttachmentOrigin {
  tabId: string
  textFingerprint: string
}

export interface ChatSnapshot {
  chat: string
  title: string
  createdAt: string
  access: ChatAccessSnapshot | null
  reasoning?: ReasoningLevel | null
  activeTurn: string | null
  attachment: AttachmentOrigin | null
  transcript: Transcript
  summary: string | null
  context: ChatContext
  results: StoredResultSummary[]
}

export interface ConnectedSessionInfo {
  connectionId: string
  profileId: string
  label: string
}

export interface CallIdentity {
  session: string
  connectionId: string
  chat: string
  turn: string
  call: string
  poolGeneration: number | null
}

export interface BoundValueDisplay {
  typeName: string
  value: string
}

export interface ReadExtension {
  timedOutAfterSeconds: number
  requestedSeconds: number
  reason: string
}

export interface ApprovalRequest {
  identity: CallIdentity
  target: string
  statement: string
  boundValues: BoundValueDisplay[]
  limits: string
  extension: ReadExtension | null
}

export interface ApprovalSnapshot {
  approvalId: string
  fingerprint: string
  request: ApprovalRequest
}

export type OperationState =
  | { state: 'awaitingApproval' }
  | { state: 'queued'; position: number }
  | { state: 'running' }
  | { state: 'stopping' }
  | { state: 'stopFailed'; message: string }

export type OperationTerminal =
  | { terminal: 'completed' }
  | { terminal: 'failed'; message: string }
  | { terminal: 'timedOut' }
  | { terminal: 'rejected' }
  | { terminal: 'cancelled' }
  | { terminal: 'stopped' }
  | { terminal: 'invalidated'; reason: string }
  | { terminal: 'abandoned' }

export type OperationKind = 'query' | 'remoteCall'

export interface OperationDetails {
  kind: OperationKind
  label: string
  target: string | null
  statement: string | null
  boundValues: BoundValueDisplay[]
  timeLimitSeconds: number | null
}

export interface RowCount {
  returned: number
  more: boolean
}

export interface OperationMetrics {
  rows: RowCount | null
  elapsedMs: number | null
}

export interface OperationRecord {
  operationId: string
  details: OperationDetails
  terminal: OperationTerminal
  metrics: OperationMetrics
}

export interface OperationSnapshot {
  operationId: string
  identity: CallIdentity
  details: OperationDetails
  state: OperationState
}

export interface SessionSnapshot {
  session: string
  info: ConnectedSessionInfo
  lastSequence: number
  chats: ChatSnapshot[]
  pendingApprovals: ApprovalSnapshot[]
  operations: OperationSnapshot[]
}

export interface ChatDirectoryEntry {
  chat: string
  title: string
  activeTurn: string | null
}

export interface SessionDirectoryEntry {
  session: string
  info: ConnectedSessionInfo
  chats: ChatDirectoryEntry[]
}

export interface ActivitySnapshot {
  lastSequence: number
  sessions: SessionDirectoryEntry[]
  pendingApprovals: ApprovalSnapshot[]
  operations: OperationSnapshot[]
}

export type ChatKey = ChatKeyRequest

export interface CreateChatRequest {
  session: string
  title: string | null
}

export interface TurnAttachment {
  tabId: string
  sql: string
}

export interface SendTurnRequest {
  session: string
  chat: string
  question: string
  attachment: TurnAttachment | null
  skill: string | null
}

export interface SentTurn {
  turn: string
  snapshot: SessionSnapshot
}

export interface ChatAccessRequest {
  session: string
  chat: string
  overrides: AccessOverrides
}

export interface ChatReasoningRequest {
  session: string
  chat: string
  reasoning: ReasoningLevel | null
}

export type ApprovalDecision = 'approve' | 'reject'

export interface ApprovalDecisionInput {
  approvalId: string
  session: string
  chat: string
  fingerprint: string
  decision: ApprovalDecision
}

export type ModelPhase = 'investigating' | 'finalAnswer' | 'reviewingMemories'

export type TurnOutcome =
  | 'answered'
  | 'stopped'
  | 'failed'
  | 'setupRequired'
  | 'roundLimit'
  | 'evidenceExhausted'
  | 'outputLimit'

export interface ToolCallFinished {
  callId: string
  round: number
  status: ToolStatus
  message: string | null
  result: RecordedResult | null
}

export type AssistantEventPayload =
  | { kind: 'sessionOpened' }
  | { kind: 'sessionClosed' }
  | { kind: 'chatCreated'; title: string }
  | { kind: 'chatDeleted' }
  | { kind: 'accessChanged'; access: ChatAccessSnapshot }
  | { kind: 'reasoningChanged'; reasoning: ReasoningLevel | null }
  | { kind: 'turnStarted'; question: string; skill?: SkillInvocation }
  | { kind: 'memoriesRecalled'; memories: RecalledMemory[] }
  | { kind: 'modelWaiting'; round: number; phase: ModelPhase }
  | { kind: 'thinkingDelta'; round: number; text: string }
  | { kind: 'textDelta'; round: number; text: string }
  | {
      kind: 'toolCallStarted'
      callId: string
      round: number
      tool: string
      label: string | null
      target: string | null
      input: unknown
    }
  | { kind: 'toolCallDenied'; callId: string; round: number; tool: string; reason: string }
  | ({ kind: 'toolCallFinished' } & ToolCallFinished)
  | { kind: 'hookNotice'; round: number; text: string }
  | { kind: 'compactionStarted'; reason: CompactionReason }
  | ({ kind: 'compactionFinished' } & CompactionRecord)
  | { kind: 'contextChanged'; context: ChatContext }
  | { kind: 'approvalRequested'; approval: ApprovalSnapshot }
  | { kind: 'approvalResolved'; approvalId: string; resolution: string }
  | { kind: 'operationUpdated'; operation: OperationSnapshot }
  | {
      kind: 'operationFinished'
      operationId: string
      identity: CallIdentity
      terminal: OperationTerminal
      metrics: OperationMetrics
    }
  | {
      kind: 'turnFinished'
      outcome: TurnOutcome
      finalRound: number
      roundLimit: number
      error: string | null
      readSummary?: ReadSummary
    }

export interface AssistantEvent {
  sequence: number
  session: string
  chat: string | null
  turn: string | null
  payload: AssistantEventPayload
}

export type {
  AuthenticateMcpServerRequest,
  ConfigureMcpServerRequest,
  EnableMcpServerRequest,
  McpAuthentication,
  McpDestination,
  McpErrorCode,
  McpServerSnapshot,
  McpToolSummary,
  SelectMcpToolsRequest,
} from './assistant-mcp'
