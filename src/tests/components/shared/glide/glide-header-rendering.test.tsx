import { describe, expect, it, vi } from 'vitest'
import {
  buildHeaderMeta,
  drawCustomHeader,
  getSortIconName,
} from '../../../../components/shared/glide/glide-header-rendering'
import type { CustomHeaderDrawing } from '../../../../components/shared/glide/glide-header-rendering'
import {
  DECORATED_HEADER_TEXT_CALLS,
  PLAIN_HEADER_TEXT_CALLS,
} from './glide-header-rendering.expected'

describe('glide-header-rendering', () => {
  it('derives sort icons and header metadata from the column definition', () => {
    expect(getSortIconName('ASC')).toBe('↑')
    expect(getSortIconName('DESC')).toBe('↓')

    const meta = buildHeaderMeta(
      { key: 'age', name: 'Age', editable: false, foreignKey: { referencedTable: 'users' } },
      [{ columnKey: 'age', direction: 'DESC' }],
      'age'
    )
    expect(meta).toEqual({
      sortDirection: 'DESC',
      isReadOnly: true,
      isGenerated: false,
      hasFkLink: true,
      isHighlighted: true,
    })

    const blobMeta = buildHeaderMeta(
      { key: 'data', name: 'Data', editable: false, isBinary: true, blobViewerEditable: true },
      [],
      undefined
    )
    expect(blobMeta.isReadOnly).toBe(false)
  })

  it('draws custom header icons and text', () => {
    const ctx = {
      fillStyle: '',
      font: '',
      textAlign: '',
      fillText: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    drawCustomHeader({
      context: ctx,
      args: {
        column: { title: 'Age' },
        rect: { x: 1, y: 2, width: 100, height: 30 },
      } as CustomHeaderDrawing['args'],
      meta: {
        sortDirection: 'ASC',
        isReadOnly: true,
        isGenerated: false,
        hasFkLink: true,
        isHighlighted: true,
      },
      theme: {
        bgSearchResult: '#eee',
        textHeaderSelected: '#111',
        textHeader: '#222',
        headerFontStyle: 'bold 12px',
        fontFamily: 'sans-serif',
        cellHorizontalPadding: 8,
      } as CustomHeaderDrawing['theme'],
    })
    expect(vi.mocked(ctx.fillText).mock.calls).toEqual(DECORATED_HEADER_TEXT_CALLS)
  })

  it('marks a generated column with ƒx in place of the read-only lock', () => {
    const ctx = {
      fillStyle: '',
      font: '',
      textAlign: '',
      fillText: vi.fn(),
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    const meta = buildHeaderMeta(
      { key: 'total', name: 'total', editable: false, isGenerated: true },
      [],
      undefined
    )
    expect(meta.isGenerated).toBe(true)
    expect(meta.isReadOnly).toBe(true)

    drawCustomHeader({
      context: ctx,
      args: {
        column: { title: 'total' },
        rect: { x: 0, y: 0, width: 120, height: 28 },
      } as CustomHeaderDrawing['args'],
      meta: meta,
      theme: {
        textHeader: '#222',
        headerFontStyle: '12px',
        fontFamily: 'sans-serif',
        cellHorizontalPadding: 8,
      } as CustomHeaderDrawing['theme'],
    })
    const drawnTexts = (ctx.fillText as unknown as ReturnType<typeof vi.fn>).mock.calls.map(
      ([text]) => text
    )
    expect(drawnTexts).toEqual(['total', 'ƒx'])
  })

  it('draws plain headers without optional canvas affordances', () => {
    const ctx = {
      fillStyle: '',
      font: '',
      textAlign: '',
      fillText: vi.fn(),
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    drawCustomHeader({
      context: ctx,
      args: {
        column: { title: 'Name' },
        rect: { x: 4, y: 6, width: 120, height: 28 },
      } as CustomHeaderDrawing['args'],
      meta: {
        sortDirection: undefined,
        isReadOnly: false,
        isGenerated: false,
        hasFkLink: false,
        isHighlighted: false,
      },
      theme: {
        bgSearchResult: '#eee',
        textHeaderSelected: '#111',
        textHeader: '#222',
        headerFontStyle: '12px',
        fontFamily: 'sans-serif',
        cellHorizontalPadding: 10,
      } as CustomHeaderDrawing['theme'],
    })
    expect(ctx.fillRect).not.toHaveBeenCalled()
    expect(vi.mocked(ctx.fillText).mock.calls).toEqual(PLAIN_HEADER_TEXT_CALLS)
  })
})
