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
import { plainTarget } from './query-status'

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

export interface CallDescription {
  verb: string
  object: string
}

interface ToolPresentation {
  icon: ComponentType<IconProps>
  describe: (input: InputFields, item: EvidenceItem) => CallDescription
}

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

interface SearchWording {
  scope: string
  fallback: string
}

function describeSearch(query: string | null, { scope, fallback }: SearchWording): CallDescription {
  if (!query) return { verb: 'Searched', object: fallback }
  return { verb: `Searched ${scope} for`, object: query }
}

function qualifiedTable(input: InputFields): string {
  const parts = [input.database, input.table].filter((part): part is string => Boolean(part))
  return parts.join('.')
}

function describeLines(input: InputFields): CallDescription {
  const [first, ...others] = input.lineRanges
  if (!first) return { verb: 'Read', object: 'lines of a stored result' }
  const more = others.length > 0 ? ` +${others.length} more` : ''
  return { verb: 'Read lines', object: `${first.startLine}–${first.endLine}${more}` }
}

function describeSavedMemory(input: InputFields): CallDescription {
  if (!input.summary) return { verb: 'Saved', object: 'a connection memory' }
  return { verb: 'Saved memory', object: input.summary }
}

function describeChangedMemory(verb: string, input: InputFields): CallDescription {
  if (input.summary) return { verb: `${verb} memory`, object: input.summary }
  if (input.id !== null) return { verb: `${verb} memory`, object: `#${input.id}` }
  return { verb: verb, object: 'a connection memory' }
}

function requestedTables(input: unknown): string {
  const sources = isRecord(input) ? input['sources'] : null
  if (!Array.isArray(sources)) return ''
  return sources.filter(isRecord).map(inputFields).map(qualifiedTable).join(', ')
}

function describeRead(_input: InputFields, item: EvidenceItem): CallDescription {
  if (item.target) return { verb: 'Read', object: plainTarget(item.target) }
  return { verb: 'Read', object: requestedTables(item.input) || 'data' }
}

const TOOL_PRESENTATIONS: Record<string, ToolPresentation> = {
  search_schema: {
    icon: MagnifyingGlass,
    describe: ({ query }) => describeSearch(query, { scope: 'schema', fallback: 'the schema' }),
  },
  search_schema_semantic: {
    icon: MagnifyingGlass,
    describe: ({ query }) =>
      describeSearch(query, { scope: 'schema index', fallback: 'the schema index' }),
  },
  inspect_table: {
    icon: Table,
    describe: (input) => ({ verb: 'Inspected', object: qualifiedTable(input) }),
  },
  search_memories: {
    icon: MagnifyingGlass,
    describe: ({ query }) =>
      describeSearch(query, { scope: 'saved memories', fallback: 'saved memories' }),
  },
  read_memory: {
    icon: BookmarkSimple,
    describe: () => ({ verb: 'Read', object: 'saved memories' }),
  },
  save_memory: { icon: BookmarkSimple, describe: describeSavedMemory },
  edit_memory: {
    icon: PencilSimple,
    describe: (input) => describeChangedMemory('Updated', input),
  },
  delete_memory: {
    icon: Trash,
    describe: (input) => describeChangedMemory('Deleted', input),
  },
  read_data: { icon: Database, describe: describeRead },
  result_metadata: {
    icon: FileText,
    describe: () => ({ verb: 'Checked', object: 'a stored result' }),
  },
  result_search: {
    icon: MagnifyingGlass,
    describe: ({ query }) =>
      describeSearch(query, { scope: 'a stored result', fallback: 'a stored result' }),
  },
  result_read_lines: { icon: FileText, describe: describeLines },
  result_read_bytes: {
    icon: FileText,
    describe: () => ({ verb: 'Read', object: 'part of a stored result' }),
  },
  result_read_chunk: {
    icon: FileText,
    describe: () => ({ verb: 'Read', object: 'the next part of a stored result' }),
  },
  result_query: { icon: Table, describe: () => ({ verb: 'Queried', object: 'a stored result' }) },
  load_skill: {
    icon: BookOpenText,
    describe: (input) => ({ verb: 'Loaded skill', object: `/${input.name ?? ''}` }),
  },
  [REMOTE_CALL_TOOL]: { icon: Wrench, describe: describeRemoteCall },
  search_remote_tools: {
    icon: Wrench,
    describe: ({ query }) =>
      describeSearch(query, { scope: 'external tools', fallback: 'external tools' }),
  },
}

const MEMORY_WRITE_TOOLS = new Set(['save_memory', 'edit_memory', 'delete_memory'])

export function isMemoryWriteTool(tool: string): boolean {
  return MEMORY_WRITE_TOOLS.has(tool)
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

function describeRemoteCall(_input: InputFields, item: EvidenceItem): CallDescription {
  const record = isRecord(item.input) ? item.input : {}
  const tool = item.label ?? nonEmptyText(record, 'tool') ?? item.tool
  const target = item.target ?? nonEmptyText(record, 'server')
  return { verb: 'Used', object: `${tool}${onTarget(target)}` }
}

function describeUnknownTool(_input: InputFields, item: EvidenceItem): CallDescription {
  return { verb: 'Used', object: `${item.label ?? item.tool}${onTarget(item.target)}` }
}

const UNKNOWN_TOOL: ToolPresentation = { icon: Wrench, describe: describeUnknownTool }

function toolPresentation(tool: string): ToolPresentation {
  const isKnownTool = Object.prototype.hasOwnProperty.call(TOOL_PRESENTATIONS, tool)
  return isKnownTool ? TOOL_PRESENTATIONS[tool] : UNKNOWN_TOOL
}

export function toolIcon(tool: string): ComponentType<IconProps> {
  return toolPresentation(tool).icon
}

export function callDescription(item: EvidenceItem): CallDescription {
  return toolPresentation(item.tool).describe(inputFields(item.input), item)
}

export function describeCall(item: EvidenceItem): string {
  const { verb, object } = callDescription(item)
  return `${verb} ${object}`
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
