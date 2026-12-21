import type { ComponentType } from 'react'
import {
  BookmarkSimple,
  BookOpenText,
  Database,
  FileText,
  MagnifyingGlass,
  PencilSimple,
  Table,
  Trash,
  Wrench,
  type IconProps,
} from '@phosphor-icons/react'
import type { OperationSnapshot, RecordedResult } from '../../lib/ai-commands'
import type { MemoryType } from '../../lib/ai-memory-commands'
import type { LiveToolState } from '../../stores/ai-store/sessions'

export interface EvidenceItem {
  callId: string
  tool: string
  label: string | null
  target: string | null
  input: unknown
  state: LiveToolState
  message: string | null
  result: RecordedResult | null
  live?: LiveCallOperation | null
}

export interface LiveCallOperation {
  operation: OperationSnapshot
  since: number | null
}

export const REMOTE_CALL_TOOL = 'call_remote_tool'

export type ToolCallKind = 'search' | 'read' | 'query' | 'memory' | 'external' | 'other'

type ToolPresentation = {
  kind: ToolCallKind
  icon: ComponentType<IconProps>
} & (
  { describe: (input: InputFields) => string } | { describeItem: (item: EvidenceItem) => string }
)

interface LineRangeInput {
  startLine: number
  endLine: number
}

interface InputFields {
  query: string | null
  database: string | null
  table: string | null
  lineRanges: LineRangeInput[]
  name: string | null
  summary: string | null
  id: number | null
}

function quoted(text: string | null): string {
  return text ? ` for “${text}”` : ''
}

function qualifiedTable(input: InputFields): string {
  const parts = [input.database, input.table].filter((part): part is string => Boolean(part))
  return parts.join('.')
}

function lineRange(input: InputFields): string {
  const [first, ...others] = input.lineRanges
  if (!first) {
    return ''
  }
  const more = others.length > 0 ? ` +${others.length} more` : ''
  return ` ${first.startLine}–${first.endLine}${more}`
}

const TOOL_PRESENTATIONS: Record<string, ToolPresentation> = {
  search_schema: {
    kind: 'search',
    icon: MagnifyingGlass,
    describe: (input) => `Searched the schema${quoted(input.query)}`,
  },
  search_schema_semantic: {
    kind: 'search',
    icon: MagnifyingGlass,
    describe: (input) => `Searched the schema index${quoted(input.query)}`,
  },
  inspect_table: {
    kind: 'read',
    icon: Table,
    describe: (input) => `Inspected ${qualifiedTable(input)}`,
  },
  search_memories: {
    kind: 'search',
    icon: MagnifyingGlass,
    describe: (input) => `Searched saved memories${quoted(input.query)}`,
  },
  read_memory: {
    kind: 'read',
    icon: BookmarkSimple,
    describe: () => 'Read saved memories',
  },
  save_memory: {
    kind: 'memory',
    icon: BookmarkSimple,
    describe: (input) =>
      input.summary ? `Saved memory “${input.summary}”` : 'Saved a connection memory',
  },
  edit_memory: {
    kind: 'memory',
    icon: PencilSimple,
    describe: (input) =>
      input.id !== null ? `Updated memory #${input.id}` : 'Updated a connection memory',
  },
  delete_memory: {
    kind: 'memory',
    icon: Trash,
    describe: (input) =>
      input.id !== null ? `Deleted memory #${input.id}` : 'Deleted a connection memory',
  },
  read_data: { kind: 'read', icon: Database, describe: () => 'Read data' },
  result_metadata: { kind: 'read', icon: FileText, describe: () => 'Checked a stored result' },
  result_search: {
    kind: 'search',
    icon: MagnifyingGlass,
    describe: (input) => `Searched${quoted(input.query)}`,
  },
  result_read_lines: {
    kind: 'read',
    icon: FileText,
    describe: (input) => `Read lines${lineRange(input)}`,
  },
  result_read_bytes: {
    kind: 'read',
    icon: FileText,
    describe: () => 'Read part of a stored result',
  },
  result_read_chunk: {
    kind: 'read',
    icon: FileText,
    describe: () => 'Read the next part of a stored result',
  },
  result_query: { kind: 'query', icon: Table, describe: () => 'Queried a stored result' },
  load_skill: {
    kind: 'other',
    icon: BookOpenText,
    describe: (input) => `Loaded skill /${input.name ?? ''}`,
  },
  [REMOTE_CALL_TOOL]: { kind: 'external', icon: Wrench, describeItem: describeRemoteCall },
  search_remote_tools: {
    kind: 'search',
    icon: Wrench,
    describe: (input) => `Searched external tools${quoted(input.query)}`,
  },
}

const STATE_SUFFIXES: Record<LiveToolState, string> = {
  running: '…',
  completed: '',
  failed: ' · failed',
  denied: ' · not allowed',
  rejected: ' · rejected',
  cancelled: ' · stopped',
  timedOut: ' · timed out',
  invalidated: ' · not run',
  unavailable: ' · unavailable',
}

function textField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' ? value : null
}

function numberField(record: Record<string, unknown>, key: string): number | null {
  const value = record[key]
  return typeof value === 'number' ? value : null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function requestsLongerRead(input: unknown): boolean {
  if (!isRecord(input)) return false
  return isRecord(input['longerLimit'])
}

function toLineRange(range: Record<string, unknown>): LineRangeInput[] {
  const startLine = numberField(range, 'start_line')
  const endLine = numberField(range, 'end_line')
  const missingBound = startLine === null || endLine === null
  if (missingBound) {
    return []
  }
  return [{ startLine, endLine }]
}

function lineRangesField(record: Record<string, unknown>): LineRangeInput[] {
  const ranges = record['ranges']
  if (!Array.isArray(ranges)) {
    return []
  }
  return ranges.filter(isRecord).flatMap(toLineRange)
}

export function inputFields(input: unknown): InputFields {
  const record = isRecord(input) ? input : {}
  return {
    query: textField(record, 'query'),
    database: textField(record, 'database'),
    table: textField(record, 'table'),
    lineRanges: lineRangesField(record),
    name: textField(record, 'name'),
    summary: textField(record, 'summary'),
    id: numberField(record, 'id'),
  }
}

export const DEFAULT_TOOL_ICON: ComponentType<IconProps> = Wrench

export const TOOL_ICONS: Record<string, ComponentType<IconProps>> = Object.fromEntries(
  Object.entries(TOOL_PRESENTATIONS).map(([tool, presentation]) => [tool, presentation.icon])
)

const FAILED_CALL_STATES = new Set<LiveToolState>(['failed', 'timedOut', 'unavailable'])

export function isFailedCall(item: EvidenceItem): boolean {
  return FAILED_CALL_STATES.has(item.state)
}

function onTarget(target: string | null): string {
  return target ? ` on ${target}` : ''
}

function nonEmptyText(record: Record<string, unknown>, key: string): string | null {
  const value = textField(record, key)
  return value || null
}

function describeRemoteCall(item: EvidenceItem): string {
  const record = isRecord(item.input) ? item.input : {}
  const tool = item.label ?? nonEmptyText(record, 'tool') ?? item.tool
  const target = item.target ?? nonEmptyText(record, 'server')
  return `Used ${tool}${onTarget(target)}`
}

function toolPresentation(tool: string): ToolPresentation | undefined {
  const isKnownTool = Object.prototype.hasOwnProperty.call(TOOL_PRESENTATIONS, tool)
  if (!isKnownTool) return undefined
  return TOOL_PRESENTATIONS[tool]
}

export function toolCallKind(tool: string): ToolCallKind {
  const presentation = toolPresentation(tool)
  if (presentation) return presentation.kind
  if (tool.startsWith('search_schema')) return TOOL_PRESENTATIONS.search_schema.kind
  if (tool.startsWith('result_read_')) return TOOL_PRESENTATIONS.result_read_lines.kind
  return 'other'
}

export function describeCall(item: EvidenceItem): string {
  const presentation = toolPresentation(item.tool)
  if (!presentation) return `Used ${item.label ?? item.tool}${onTarget(item.target)}`
  if ('describeItem' in presentation) return presentation.describeItem(item)
  return presentation.describe(inputFields(item.input))
}

export function describeEvidence(item: EvidenceItem): string {
  const description = describeCall(item)
  const suffix = STATE_SUFFIXES[item.state]
  const explainsOutcome = item.state !== 'completed' && Boolean(item.message)
  const reason = explainsOutcome ? `: ${item.message}` : ''
  return `${description}${suffix}${reason}`
}

export interface MemoryWriteDetails {
  memoryType: MemoryType | null
  content: string | null
}

const VALID_MEMORY_TYPES = new Set<string>(['domain', 'schema', 'gotcha', 'preference'])

function parseMemoryType(value: string | null): MemoryType | null {
  const isKnownType = value !== null && VALID_MEMORY_TYPES.has(value)
  if (!isKnownType) return null
  return value as MemoryType
}

export function memoryWriteDetails(item: EvidenceItem): MemoryWriteDetails | null {
  const isInspectableWrite = item.tool === 'save_memory' || item.tool === 'edit_memory'
  const isCompletedWrite = isInspectableWrite && item.state === 'completed'
  if (!isCompletedWrite) return null
  const record = isRecord(item.input) ? item.input : {}
  const memoryType = parseMemoryType(textField(record, 'type'))
  const content = nonEmptyText(record, 'content')
  const hasDetails = memoryType !== null || content !== null
  if (!hasDetails) return null
  return { memoryType: memoryType, content: content }
}
