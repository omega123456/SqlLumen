import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DdlPanel } from '../../../components/schema-info/DdlPanel'
import { expectToast } from '../../ipc-mock'
import { requireDefined } from '../../helpers/assertion-utils'
import { useToastStore } from '../../../stores/toast-store'
import * as contextMenuUtils from '../../../lib/context-menu-utils'
import type { TableMetadata } from '../../../types/schema'

let clipboardWriteTextSpy: ReturnType<typeof vi.spyOn>
let writeClipboardTextSpy: ReturnType<typeof vi.spyOn>

function makeMetadata(overrides: Partial<TableMetadata> = {}): TableMetadata {
  return {
    engine: 'InnoDB',
    collation: 'utf8mb4_general_ci',
    autoIncrement: 101,
    createTime: '2023-01-01',
    tableRows: 1000,
    dataLength: 16384,
    indexLength: 8192,
    ...overrides,
  }
}

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  clipboardWriteTextSpy = vi
    .spyOn(navigator.clipboard, 'writeText')
    .mockImplementation(() => Promise.resolve())
  writeClipboardTextSpy = vi.spyOn(contextMenuUtils, 'writeClipboardText')
})

describe('DdlPanel', () => {
  it('renders DDL text', () => {
    const ddl = 'CREATE TABLE `users` (`id` bigint NOT NULL)'

    render(<DdlPanel ddl={ddl} objectType="table" metadata={makeMetadata()} />)

    expect(screen.getByTestId('ddl-panel')).toBeInTheDocument()
    // The code block should contain the DDL text
    const codeEl = screen.getByTestId('ddl-panel').querySelector('code')
    expect(codeEl?.textContent).toContain('CREATE TABLE')
  })

  it('Copy SQL button exists and calls writeClipboardText', async () => {
    const user = userEvent.setup()
    const ddl = 'CREATE TABLE `users` (`id` bigint NOT NULL)'

    render(<DdlPanel ddl={ddl} objectType="table" metadata={makeMetadata()} />)

    const copyBtn = screen.getByText('Copy SQL')
    expect(copyBtn).toBeInTheDocument()

    await user.click(copyBtn)
    expect(writeClipboardTextSpy).toHaveBeenCalledWith(ddl)
    await expectToast('success', 'Copied to clipboard')
  })

  it('Copy SQL works in ddl-only mode and shows success toast', async () => {
    const user = userEvent.setup()
    const ddl = 'CREATE VIEW `v` AS SELECT 1'

    render(<DdlPanel ddl={ddl} objectType="view" />)

    await user.click(screen.getByText('Copy SQL'))
    expect(writeClipboardTextSpy).toHaveBeenCalledWith(ddl)
    expect(clipboardWriteTextSpy).toHaveBeenCalledWith(ddl)
    await expectToast('success', 'Copied to clipboard')
  })

  it('shows error toast when clipboard copy fails', async () => {
    const user = userEvent.setup()
    writeClipboardTextSpy.mockRejectedValueOnce(new Error('clipboard denied'))

    render(<DdlPanel ddl="CREATE VIEW `v` AS SELECT 1" objectType="view" />)

    await user.click(screen.getByText('Copy SQL'))
    await expectToast('error', 'clipboard denied')
  })

  it('shows MetadataCard for tables', () => {
    render(
      <DdlPanel ddl="CREATE TABLE `t` (`id` int)" objectType="table" metadata={makeMetadata()} />
    )

    expect(screen.getByTestId('metadata-card')).toBeInTheDocument()
  })

  it('does NOT show MetadataCard for views', () => {
    render(<DdlPanel ddl="CREATE VIEW `v` AS SELECT 1" objectType="view" />)

    expect(screen.queryByTestId('metadata-card')).not.toBeInTheDocument()
  })

  it('does NOT show MetadataCard for procedures', () => {
    render(<DdlPanel ddl="CREATE PROCEDURE sp() BEGIN END" objectType="procedure" />)

    expect(screen.queryByTestId('metadata-card')).not.toBeInTheDocument()
  })

  it('DDL is rendered as React elements (not innerHTML)', () => {
    const { container } = render(<DdlPanel ddl="CREATE TABLE `t` (`id` int)" objectType="view" />)

    const codeElement = requireDefined(container.querySelector('code'), 'code element')
    const spans = Array.from(codeElement.querySelectorAll('span'))
    expect(codeElement.textContent).toBe('CREATE TABLE `t` (`id` int)')
    expect(spans.map((span) => span.textContent)).toEqual(['CREATE', 'TABLE', '`t`', '`id`', 'int'])

    const rawHtmlElements = Array.from(container.querySelectorAll('[dangerouslySetInnerHTML]'))
    expect(rawHtmlElements).toEqual([])
  })

  it('keywords are wrapped in keyword token spans', () => {
    const { container } = render(<DdlPanel ddl="CREATE TABLE" objectType="view" />)

    const keywordSpans = container.querySelectorAll('span')
    const keywordTexts = Array.from(keywordSpans)
      .filter((span) => span.dataset.token === 'keyword')
      .map((span) => span.textContent)

    expect(keywordTexts).toContain('CREATE')
    expect(keywordTexts).toContain('TABLE')
  })

  it('backtick identifiers are wrapped in identifier token spans', () => {
    const { container } = render(<DdlPanel ddl="CREATE TABLE `users`" objectType="view" />)

    const identSpans = Array.from(container.querySelectorAll('span')).filter(
      (span) => span.dataset.token === 'identifier'
    )
    expect(identSpans.some((span) => span.textContent === '`users`')).toBe(true)
  })

  it('highlights routine DDL keywords and data types for schema-only views', () => {
    const ddl =
      'CREATE FUNCTION `fn_total`(order_id BIGINT) RETURNS DECIMAL(10,2) DETERMINISTIC\nBEGIN\n  RETURN 0.00;\nEND'

    const { container } = render(<DdlPanel ddl={ddl} objectType="function" />)

    const spans = Array.from(container.querySelectorAll('span'))
    const keywordTexts = spans
      .filter((span) => span.dataset.token === 'keyword')
      .map((span) => span.textContent)
    const typeTexts = spans
      .filter((span) => span.dataset.token === 'type')
      .map((span) => span.textContent)

    expect(keywordTexts).toEqual(
      expect.arrayContaining([
        'CREATE',
        'FUNCTION',
        'RETURNS',
        'DETERMINISTIC',
        'BEGIN',
        'RETURN',
        'END',
      ])
    )
    expect(typeTexts).toEqual(expect.arrayContaining(['BIGINT', 'DECIMAL']))
  })

  it('uses the same label text format as table DDL preview', () => {
    render(<DdlPanel ddl="CREATE PROCEDURE p() BEGIN END" objectType="procedure" />)

    expect(screen.getByText('DDL')).toBeInTheDocument()
  })

  it('no dangerouslySetInnerHTML used', () => {
    const { container } = render(<DdlPanel ddl="SELECT * FROM `t`" objectType="view" />)

    const codeElement = requireDefined(container.querySelector('code'), 'code element')
    const children = Array.from(codeElement.children)
    expect(codeElement.textContent).toBe('SELECT * FROM `t`')
    expect(children.map((child) => child.textContent)).toEqual(['SELECT', 'FROM', '`t`'])
    expect(children.every((child) => child.tagName === 'SPAN')).toBe(true)
  })

  it('does not duplicate column list on DDL tab (use Columns sub-tab)', () => {
    render(
      <DdlPanel ddl="CREATE TABLE `t` (`id` bigint)" objectType="table" metadata={makeMetadata()} />
    )

    expect(screen.queryByText('Columns Definition')).not.toBeInTheDocument()
    expect(screen.queryByTestId('columns-panel')).not.toBeInTheDocument()
  })
})
