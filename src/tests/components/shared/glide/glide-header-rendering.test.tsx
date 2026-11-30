import { describe, expect, it, vi } from 'vitest'
import { createMockCanvasContext } from '../../../helpers/glide-grid-harness'
import {
  buildHeaderMeta,
  drawCustomHeader,
  getSortIconName,
} from '../../../../components/shared/glide/glide-header-rendering'
import {
  DECORATED_HEADER_TEXT_CALLS,
  PLAIN_HEADER_TEXT_CALLS,
} from './glide-header-rendering.expected'
import {
  DECORATED_HEADER_ARGS,
  DECORATED_HEADER_THEME,
  GENERATED_HEADER_ARGS,
  GENERATED_HEADER_THEME,
  PLAIN_HEADER_ARGS,
  PLAIN_HEADER_THEME,
} from './glide-header-rendering.fixtures'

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
    const canvasContext = createMockCanvasContext()
    drawCustomHeader({
      context: canvasContext,
      args: DECORATED_HEADER_ARGS,
      meta: {
        sortDirection: 'ASC',
        isReadOnly: true,
        isGenerated: false,
        hasFkLink: true,
        isHighlighted: true,
      },
      theme: DECORATED_HEADER_THEME,
    })
    expect(vi.mocked(canvasContext.fillText).mock.calls).toEqual(DECORATED_HEADER_TEXT_CALLS)
  })

  it('marks a generated column with ƒx in place of the read-only lock', () => {
    const canvasContext = createMockCanvasContext()
    const meta = buildHeaderMeta(
      { key: 'total', name: 'total', editable: false, isGenerated: true },
      [],
      undefined
    )
    expect(meta.isGenerated).toBe(true)
    expect(meta.isReadOnly).toBe(true)

    drawCustomHeader({
      context: canvasContext,
      args: GENERATED_HEADER_ARGS,
      meta: meta,
      theme: GENERATED_HEADER_THEME,
    })
    const drawnTexts = vi.mocked(canvasContext.fillText).mock.calls.map(([text]) => text)
    expect(drawnTexts).toEqual(['total', 'ƒx'])
  })

  it('draws plain headers without optional canvas affordances', () => {
    const canvasContext = createMockCanvasContext()
    drawCustomHeader({
      context: canvasContext,
      args: PLAIN_HEADER_ARGS,
      meta: {
        sortDirection: undefined,
        isReadOnly: false,
        isGenerated: false,
        hasFkLink: false,
        isHighlighted: false,
      },
      theme: PLAIN_HEADER_THEME,
    })
    expect(canvasContext.fillRect).not.toHaveBeenCalled()
    expect(vi.mocked(canvasContext.fillText).mock.calls).toEqual(PLAIN_HEADER_TEXT_CALLS)
  })
})
