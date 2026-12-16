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
import type { RecordedResult } from '../../lib/ai-commands'
import type { MemoryType } from '../../lib/ai-memory-commands'
import { BYTES_PER_KILOBYTE, BYTES_PER_MEGABYTE } from '../../lib/units'
import type { LiveToolState } from '../../stores/ai-store/sessions'

const EXCERPT_LINE_LIMIT = 6
const ELLIPSIS = ' …'

export interface EvidenceItem {
  callId: string
  tool: string
  label: string | null
  target: string | null
  input: unknown
  state: LiveToolState
  message: string | null
  result: RecordedResult | null
}

interface ToolPresentation {
  icon: ComponentType<IconProps>
  describe: (input: InputFields) => string
}

interface InputFields {
  query: string | null
  database: string | null
  table: string | null
  startLine: number | null
  endLine: number | null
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
  const hasRange = input.startLine !== null && input.endLine !== null
  return hasRange ? ` ${input.startLine}–${input.endLine}` : ''
}

const TOOL_PRESENTATIONS: Record<string, ToolPresentation> = {
  search_schema: {
    icon: MagnifyingGlass,
    describe: (input) => `Searched the schema${quoted(input.query)}`,
  },
  search_schema_semantic: {
    icon: MagnifyingGlass,
    describe: (input) => `Searched the schema index${quoted(input.query)}`,
  },
  inspect_table: { icon: Table, describe: (input) => `Inspected ${qualifiedTable(input)}` },
  search_memories: {
    icon: MagnifyingGlass,
    describe: (input) => `Searched saved memories${quoted(input.query)}`,
  },
  read_memory: {
    icon: BookmarkSimple,
    describe: () => 'Read saved memories',
  },
  save_memory: {
    icon: BookmarkSimple,
    describe: (input) =>
      input.summary ? `Saved memory “${input.summary}”` : 'Saved a connection memory',
  },
  edit_memory: {
    icon: PencilSimple,
    describe: (input) =>
      input.id !== null ? `Updated memory #${input.id}` : 'Updated a connection memory',
  },
  delete_memory: {
    icon: Trash,
    describe: (input) =>
      input.id !== null ? `Deleted memory #${input.id}` : 'Deleted a connection memory',
  },
  read_data: { icon: Database, describe: () => 'Read data' },
  result_metadata: { icon: FileText, describe: () => 'Checked a stored result' },
  result_search: { icon: MagnifyingGlass, describe: (input) => `Searched${quoted(input.query)}` },
  result_read_lines: { icon: FileText, describe: (input) => `Read lines${lineRange(input)}` },
  result_read_bytes: { icon: FileText, describe: () => 'Read part of a stored result' },
  result_read_chunk: { icon: FileText, describe: () => 'Read the next part of a stored result' },
  load_skill: { icon: BookOpenText, describe: (input) => `Loaded skill /${input.name ?? ''}` },
  search_remote_tools: {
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

export function inputFields(input: unknown): InputFields {
  const record = isRecord(input) ? input : {}
  return {
    query: textField(record, 'query'),
    database: textField(record, 'database'),
    table: textField(record, 'table'),
    startLine: numberField(record, 'start_line'),
    endLine: numberField(record, 'end_line'),
    name: textField(record, 'name'),
    summary: textField(record, 'summary'),
    id: numberField(record, 'id'),
  }
}

export const DEFAULT_TOOL_ICON: ComponentType<IconProps> = Wrench

export const TOOL_ICONS: Record<string, ComponentType<IconProps>> = Object.fromEntries(
  Object.entries(TOOL_PRESENTATIONS).map(([tool, presentation]) => [tool, presentation.icon])
)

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

function describeCall(item: EvidenceItem): string {
  if (item.tool === 'call_remote_tool') return describeRemoteCall(item)
  const presentation = TOOL_PRESENTATIONS[item.tool]
  if (presentation) return presentation.describe(inputFields(item.input))
  return `Used ${item.label ?? item.tool}${onTarget(item.target)}`
}

export function describeEvidence(item: EvidenceItem): string {
  const description = describeCall(item)
  const suffix = STATE_SUFFIXES[item.state]
  const explainsOutcome = item.state !== 'completed' && Boolean(item.message)
  const reason = explainsOutcome ? `: ${item.message}` : ''
  return `${description}${suffix}${reason}`
}

export function formatRetainedSize(bytes: number): string {
  if (bytes >= BYTES_PER_MEGABYTE) return `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MiB`
  if (bytes >= BYTES_PER_KILOBYTE) return `${Math.round(bytes / BYTES_PER_KILOBYTE)} KiB`
  return `${bytes} B`
}

const FORM_LABELS: Record<RecordedResult['form'], string> = {
  inline: 'In the conversation',
  stored: 'Temporary file',
  storageFull: 'Storage full · not kept',
  unavailable: 'Not kept',
}

export function resultSizeLabel(result: RecordedResult): string {
  const parts = [formatRetainedSize(result.retainedBytes), FORM_LABELS[result.form]]
  if (result.truncated) parts.push('truncated')
  if (result.completeness !== 'complete') parts.push(`${result.completeness} result`)
  return parts.join(' · ')
}

export function shortExcerpt(excerpt: string): string {
  const lines = excerpt.split('\n')
  if (lines.length <= EXCERPT_LINE_LIMIT) return excerpt
  return `${lines.slice(0, EXCERPT_LINE_LIMIT).join('\n')}${ELLIPSIS}`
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

export function isLargeResult(result: RecordedResult | null): result is RecordedResult {
  return result !== null && result.form !== 'inline'
}
