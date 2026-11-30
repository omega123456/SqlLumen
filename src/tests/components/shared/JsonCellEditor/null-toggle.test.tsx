import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GlideDataGrid } from '../../../../components/shared/glide/GlideDataGrid'
import { getGlideEditor } from '../../../../components/shared/glide/glide-editors'
import type { GridHandle } from '../../../../components/shared/glide/glide-grid-types'
import { installGlideTestViewport, mountGlidePortal } from '../../../helpers/glide-grid-harness'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import { PAYLOAD_GLIDE_COLUMNS } from './JsonCellEditor.fixtures'
import {
  capturedCallbacks,
  FIRST_CELL,
  JSON_GRID_CELL,
  JSON_GRID_COLUMN,
  JSON_GRID_ROW,
  renderEditor,
  setUpJsonCellEditorTest,
  tearDownJsonCellEditorTest,
} from './test-helpers'

describe('JsonCellEditor', () => {
  beforeEach(() => {
    setUpJsonCellEditorTest()
  })

  afterEach(() => {
    tearDownJsonCellEditorTest()
  })

  it('toggles nullable JSON values to NULL and back to the pretty-printed original', async () => {
    const props = renderEditor()

    fireEvent.click(screen.getByRole('button', { name: 'NULL' }))

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: null })
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', null)
    expect(screen.getByTestId('json-cell-editor-surface')).toHaveTextContent('NULL')

    fireEvent.click(screen.getByRole('button', { name: 'NULL' }))

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenLastCalledWith({ payload: '{\n  "alpha": 1\n}' })
    })
    expect(props.updateCellValue).toHaveBeenLastCalledWith(
      TEST_TAB_ID,
      'payload',
      '{\n  "alpha": 1\n}'
    )
  })

  it('does not close from Monaco blur before a NULL marker click can toggle the value', async () => {
    const props = renderEditor()
    const nullButton = screen.getByRole('button', { name: 'NULL' })

    fireEvent.mouseDown(nullButton)
    capturedCallbacks.blurHandler?.()
    fireEvent.click(nullButton)

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: null })
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', null)
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('keeps the Glide overlay open through a NULL toggle and commits on a real outside click', async () => {
    installGlideTestViewport()
    mountGlidePortal()
    const onCellEdited = vi.fn()
    const gridHandle = createRef<GridHandle>()
    render(
      <GlideDataGrid
        ref={gridHandle}
        columns={PAYLOAD_GLIDE_COLUMNS}
        rows={[JSON_GRID_ROW]}
        getCellContent={() => JSON_GRID_CELL}
        onCellEdited={onCellEdited}
        provideEditor={() => getGlideEditor(JSON_GRID_COLUMN, 'json') ?? undefined}
      />
    )
    act(() => {
      gridHandle.current?.selectCell(FIRST_CELL, { enableEditor: true, shouldFocusCell: false })
    })
    const nullButton = await screen.findByRole('button', { name: 'NULL' })

    fireEvent.mouseDown(nullButton)
    fireEvent.click(nullButton)

    expect(screen.getByTestId('json-cell-editor-surface')).toHaveAttribute('data-null', 'true')
    expect(onCellEdited).not.toHaveBeenCalled()

    fireEvent.mouseDown(document.body)

    expect(screen.queryByTestId('glide-json-editor')).not.toBeInTheDocument()
    expect(onCellEdited).toHaveBeenCalledWith([FIRST_CELL.idx, FIRST_CELL.rowIdx], {
      ...JSON_GRID_CELL,
      data: '',
      displayData: 'NULL',
      copyData: 'NULL',
    })
  })

  it('ignores a Monaco blur raised during document-capture mousedown on the NULL toggle', async () => {
    const props = renderEditor()
    const nullButton = screen.getByRole('button', { name: 'NULL' })

    const triggerBlurDuringCapture = () => {
      capturedCallbacks.blurHandler?.()
    }

    document.addEventListener('mousedown', triggerBlurDuringCapture, true)
    try {
      fireEvent.mouseDown(nullButton)
      fireEvent.click(nullButton)
    } finally {
      document.removeEventListener('mousedown', triggerBlurDuringCapture, true)
    }

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: null })
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', null)
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('toggles null JSON values back to a valid default object', async () => {
    const props = renderEditor({
      row: { payload: null },
      cancelRestoreValue: null,
    })

    fireEvent.click(screen.getByRole('button', { name: 'NULL' }))

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{}' })
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{}')
  })
})
