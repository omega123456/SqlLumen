import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { HookNotice, ToolEvidence } from '../../../components/ai-panel/ToolEvidence'
import {
  describeEvidence,
  formatRetainedSize,
  resultSizeLabel,
  shortExcerpt,
} from '../../../components/ai-panel/tool-evidence-model'
import {
  COMPLETED_REMOTE_EVIDENCE,
  DENIED_READ_EVIDENCE,
  DENIED_REMOTE_EVIDENCE,
  HANDBOOK_EVIDENCE,
  LARGE_HANDBOOK_RESULT,
  LINE_READ_EVIDENCE,
  MALFORMED_REMOTE_EVIDENCE,
  MEGABYTE_SAMPLE,
  SMALL_BYTE_SAMPLE,
} from './assistant.fixtures'

describe('ToolEvidence and HookNotice', () => {
  it('renders large stored results with size, truncation, completeness and short excerpt', () => {
    render(<ToolEvidence item={HANDBOOK_EVIDENCE} />)

    expect(screen.getByTestId('ai-tool-evidence')).toHaveTextContent('Used handbook_read_document')
    const excerpt = screen.getByTestId('ai-result-excerpt')
    expect(excerpt).toHaveTextContent('Delivery codes')
    expect(excerpt).toHaveTextContent('184 KiB · Temporary file · truncated · incomplete result')
    expect(excerpt).toHaveTextContent('Retained longest prefix within storage limit.')
    expect(excerpt).toHaveTextContent('Line 6 …')
    expect(excerpt).not.toHaveTextContent('Line 7')
  })

  it('renders line reads, denied tool reasons and hook notices cleanly', () => {
    render(
      <>
        <ToolEvidence item={LINE_READ_EVIDENCE} />
        <ToolEvidence item={DENIED_READ_EVIDENCE} />
        <HookNotice text="Repeat skipped" />
      </>
    )

    expect(screen.getAllByTestId('ai-tool-evidence').map((el) => el.textContent)).toEqual([
      'Read lines 418–426',
      'Read data · not allowed: Writes are never allowed',
    ])
    expect(screen.getByTestId('ai-hook-notice')).toHaveTextContent('Repeat skipped')
    expect(formatRetainedSize(MEGABYTE_SAMPLE)).toBe('2.0 MiB')
    expect(formatRetainedSize(SMALL_BYTE_SAMPLE)).toBe('512 B')
    expect(resultSizeLabel(LARGE_HANDBOOK_RESULT)).toContain('184 KiB')
    expect(shortExcerpt('only one line')).toBe('only one line')
    expect(describeEvidence(LINE_READ_EVIDENCE)).toBe('Read lines 418–426')
    expect(describeEvidence(COMPLETED_REMOTE_EVIDENCE)).toBe('Used codemap_route on forge-mcp')
    expect(describeEvidence(DENIED_REMOTE_EVIDENCE)).toBe(
      'Used codemap_route on forge-mcp · not allowed: The arguments do not match the current MCP schema.'
    )
    expect(describeEvidence(MALFORMED_REMOTE_EVIDENCE)).toBe(
      'Used call_remote_tool · not allowed: The arguments do not match the current MCP schema.'
    )
  })
})
