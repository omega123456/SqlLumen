import { describe, expect, it } from 'vitest'
import { describeCall, type EvidenceItem } from '../../../components/ai-panel/tool-evidence-model'
import {
  COMPLETED_REMOTE_EVIDENCE,
  DENIED_REMOTE_EVIDENCE,
  HANDBOOK_EVIDENCE,
  LINE_READ_EVIDENCE,
  MALFORMED_REMOTE_EVIDENCE,
  TOOL_DESCRIPTIONS,
} from './assistant.fixtures'

function toolCall(tool: string, input: unknown): EvidenceItem {
  return { ...LINE_READ_EVIDENCE, tool: tool, input: input }
}

describe('describeCall', () => {
  it('describes external tools by label, server and tool name', () => {
    expect(describeCall(HANDBOOK_EVIDENCE)).toBe('Used handbook_read_document')
    expect(describeCall(COMPLETED_REMOTE_EVIDENCE)).toBe('Used codemap_route on forge-mcp')
    expect(describeCall(DENIED_REMOTE_EVIDENCE)).toBe('Used codemap_route on forge-mcp')
    expect(describeCall(MALFORMED_REMOTE_EVIDENCE)).toBe('Used call_remote_tool')
  })

  it('describes built-in reads, searches and memory changes with and without their input', () => {
    const described = TOOL_DESCRIPTIONS.map(({ tool, input }) =>
      describeCall(toolCall(tool, input))
    )
    expect(described).toEqual(TOOL_DESCRIPTIONS.map(({ text }) => text))
  })
})
