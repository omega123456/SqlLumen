import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import JsonCellEditor from '../../../../components/shared/JsonCellEditor'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import { renderEditor, setUpJsonCellEditorTest, tearDownJsonCellEditorTest } from './test-helpers'

describe('JsonCellEditor', () => {
  beforeEach(() => {
    setUpJsonCellEditorTest()
  })

  afterEach(() => {
    tearDownJsonCellEditorTest()
  })

  it('preserves the original string when blur only normalizes whitespace', async () => {
    const props = renderEditor({
      row: { payload: '{"alpha":1,"beta":{"ok":true}}' },
    })

    fireEvent.blur(screen.getByTestId('json-monaco'))

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith(
        { payload: '{"alpha":1,"beta":{"ok":true}}' },
        true
      )
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(
      TEST_TAB_ID,
      'payload',
      '{"alpha":1,"beta":{"ok":true}}'
    )
    expect(props.onClose).toHaveBeenCalledWith(true, false)
  })

  it('cancels edits on Escape and restores the original value', async () => {
    const props = renderEditor()

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })
    fireEvent.keyDown(screen.getByTestId('json-monaco'), { key: 'Escape' })

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{"alpha":1}' }, false)
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{"alpha":1}')
    expect(props.onClose).toHaveBeenCalledWith(false, false)
  })

  it('pushes draft edits through onRowChange and store sync while typing', async () => {
    const props = renderEditor()

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{\n  "alpha": 2\n}' })
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{\n  "alpha": 2\n}')
    expect(props.syncCellValue).toHaveBeenCalledWith(TEST_TAB_ID, {
      rowData: { payload: '{"alpha":1}' },
      column: 'payload',
      value: '{\n  "alpha": 2\n}',
    })
  })

  it('commits the latest draft value after it has already synced during editing', async () => {
    const onRowChange = vi.fn()
    const onClose = vi.fn()
    const updateCellValue = vi.fn()
    const syncCellValue = vi.fn()

    function Harness() {
      const [row, setRow] = useState<Record<string, unknown>>({ payload: '{"alpha":1}' })

      return (
        <JsonCellEditor
          row={row}
          column={{ key: 'payload' }}
          onRowChange={(nextRow, commitChanges) => {
            onRowChange(nextRow, commitChanges)
            setRow(nextRow)
          }}
          onClose={onClose}
          isNullable
          tabId={TEST_TAB_ID}
          updateCellValue={updateCellValue}
          syncCellValue={syncCellValue}
        />
      )
    }

    render(<Harness />)

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })

    await waitFor(() => {
      expect(onRowChange).toHaveBeenCalledWith({ payload: '{\n  "alpha": 2\n}' }, undefined)
    })

    fireEvent.blur(screen.getByTestId('json-monaco'))

    await waitFor(() => {
      expect(onRowChange).toHaveBeenLastCalledWith({ payload: '{\n  "alpha": 2\n}' }, true)
    })
    expect(updateCellValue).toHaveBeenLastCalledWith(TEST_TAB_ID, 'payload', '{\n  "alpha": 2\n}')
    expect(onClose).toHaveBeenCalledWith(true, false)
  })

  it('does not commit on plain Enter so Monaco can keep multiline editing', () => {
    const props = renderEditor()

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })
    fireEvent.keyDown(screen.getByTestId('json-monaco'), { key: 'Enter' })

    expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{\n  "alpha": 2\n}' })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{\n  "alpha": 2\n}')
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('commits the edited value on Mod+Enter and returns focus to the grid', async () => {
    const props = renderEditor()

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })
    fireEvent.keyDown(screen.getByTestId('json-monaco'), { key: 'Enter', ctrlKey: true })

    await waitFor(() => {
      expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{\n  "alpha": 2\n}' }, true)
    })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{\n  "alpha": 2\n}')
    expect(props.onClose).toHaveBeenCalledWith(true, true)
  })

  it('does not commit on Tab so Monaco can keep indentation behavior', () => {
    const props = renderEditor()

    fireEvent.change(screen.getByTestId('json-monaco'), {
      target: { value: '{\n  "alpha": 2\n}' },
    })
    fireEvent.keyDown(screen.getByTestId('json-monaco'), { key: 'Tab' })

    expect(props.onRowChange).toHaveBeenCalledWith({ payload: '{\n  "alpha": 2\n}' })
    expect(props.updateCellValue).toHaveBeenCalledWith(TEST_TAB_ID, 'payload', '{\n  "alpha": 2\n}')
    expect(props.onClose).not.toHaveBeenCalled()
  })
})
