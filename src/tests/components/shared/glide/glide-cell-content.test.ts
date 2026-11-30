import { GridCellKind } from '@glideapps/glide-data-grid'
import { describe, expect, it } from 'vitest'
import {
  classifyCellValue,
  buildBlobCell,
  buildForeignKeyCell,
  formatBlobDisplayValue,
} from '../../../../components/shared/glide/glide-cell-content'

const TWO_BYTES = 2
const TWO_BYTE_BLOB = new Uint8Array(TWO_BYTES)
const THREE_BYTES = 3

describe('glide-cell-content', () => {
  it('classifies BLOB cells', () => {
    const cell = classifyCellValue('[BLOB 12 B]', 'data')
    expect(cell.isBlob).toBe(true)
    expect(cell.displayValue).toBe('[BLOB 12 B]')
    expect(buildBlobCell(cell.displayValue).style).toBe('faded')
  })

  it('renders a staged empty envelope as [BLOB - 0 B*]', () => {
    const cell = classifyCellValue({ __sqllumen_blob__: true, kind: 'empty' }, 'photo')
    expect(cell.isBlob).toBe(true)
    expect(cell.displayValue).toBe('[BLOB - 0 B*]')
  })

  it('renders a staged null envelope as NULL with pending highlight', () => {
    const cell = classifyCellValue({ __sqllumen_blob__: true, kind: 'null' }, 'photo', {
      isModified: true,
    })
    expect(cell.isNull).toBe(true)
    expect(cell.isBlob).toBe(false)
    expect(cell.displayValue).toBe('NULL')
    expect(cell.isModified).toBe(true)
  })

  it('falls back to [BLOB - 0 B*] for a bytes envelope with malformed base64', () => {
    const cell = classifyCellValue(
      { __sqllumen_blob__: true, kind: 'bytes', base64: '@@not base64@@' },
      'photo'
    )
    expect(cell.displayValue).toBe('[BLOB - 0 B*]')
  })

  it('formats blob display values and builds foreign key cells', () => {
    expect(formatBlobDisplayValue(TWO_BYTE_BLOB)).toBe('[BLOB - 2 B]')
    expect(formatBlobDisplayValue(new ArrayBuffer(THREE_BYTES))).toBe('[BLOB - 3 B]')
    expect(formatBlobDisplayValue('plain')).toBe('[BLOB]')
    const isBlobColumn = true
    expect(formatBlobDisplayValue('aGk=', isBlobColumn)).toBe('[BLOB - 2 B]')

    const flags = classifyCellValue(new Uint8Array([1]), 'avatar', {
      isBlobColumn: true,
      isReadOnly: true,
      isModified: true,
      isFkCell: true,
      isSelectedRow: true,
      isEditingRow: true,
      isNewRow: true,
      highlightedColumnKey: 'avatar',
    })
    expect(flags).toMatchObject({ isBlob: true, isReadOnly: true, isHighlightedColumn: true })
    const fkCell = buildForeignKeyCell('42', flags)
    expect(fkCell.kind).toBe(GridCellKind.Text)
  })
})
