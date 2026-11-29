import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { type ComponentProps, createRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { applyResolvedTheme } from '../../../lib/theme-tokens'
import { useThemeStore } from '../../../stores/theme-store'
import JsonCellEditor from '../../../components/shared/JsonCellEditor'
import { GlideDataGrid } from '../../../components/shared/glide/GlideDataGrid'
import {
  getGlideEditor,
  type GlideEditableTextCell,
} from '../../../components/shared/glide/glide-editors'
import type { GridColumn, GridHandle } from '../../../components/shared/glide/glide-grid-types'
import {
  installGlideTestViewport,
  mountGlidePortal,
  removeGlidePortal,
} from '../../helpers/glide-grid-harness'
import { makeCellEditorProps } from '../../helpers/monaco-fakes'
import { TEST_TAB_ID } from '../../helpers/test-constants'

const mockDefineTheme = vi.fn()
const mockSetTheme = vi.fn()
const mockFocus = vi.fn()
const mockDisposeBlur = vi.fn()
const mockObserve = vi.fn()
const mockDisconnect = vi.fn()

const FIRST_CELL = { idx: 0, rowIdx: 0 }

const JSON_GRID_COLUMN: GridColumn<unknown> = { key: 'payload', name: 'payload' }

const JSON_GRID_ROW = { payload: '{"alpha":1}' }

const JSON_GRID_CELL: GlideEditableTextCell = {
  kind: GridCellKind.Text,
  data: '{"alpha":1}',
  displayData: '{"alpha":1}',
  allowOverlay: true,
  readonly: false,
  glideEditorData: {
    row: JSON_GRID_ROW,
    columnKey: 'payload',
    isNullable: true,
  },
}

let blurHandler: (() => void) | null = null
let mutationObserverCallback: MutationCallback | null = null

class MockMutationObserver {
  constructor(callback: MutationCallback) {
    mutationObserverCallback = callback
  }

  observe = mockObserve
  disconnect = mockDisconnect
}

vi.mock('@monaco-editor/react', async () => {
  const React = await import('react')

  function MockMonacoEditor(props: Record<string, unknown>) {
    React.useEffect(() => {
      const onMount = props.onMount as ((editor: unknown, monaco: unknown) => void) | undefined
      if (!onMount) {
        return
      }

      const editor = {
        focus: mockFocus,
        addCommand: vi.fn(),
        onDidBlurEditorWidget: (callback: () => void) => {
          blurHandler = callback
          return {
            dispose: mockDisposeBlur,
          }
        },
      }
      const monaco = {
        editor: {
          defineTheme: mockDefineTheme,
          setTheme: mockSetTheme,
        },
        KeyCode: { F1: 59 },
      }

      onMount(editor, monaco)
    }, [props.onMount])

    return React.createElement('textarea', {
      'data-testid': 'json-monaco',
      value: (props.value as string) ?? '',
      onChange: (event: { target: { value: string } }) => {
        const fn = props.onChange as ((value: string | undefined) => void) | undefined
        fn?.(event.target.value)
      },
      onBlur: () => {
        blurHandler?.()
      },
    })
  }

  return {
    default: MockMonacoEditor,
  }
})

function renderEditor(
  overrides: Partial<ComponentProps<typeof JsonCellEditor>> = {}
): ComponentProps<typeof JsonCellEditor> {
  const props: ComponentProps<typeof JsonCellEditor> = makeCellEditorProps({
    row: { payload: '{"alpha":1}' },
    column: { key: 'payload' },
    columnMeta: undefined,
    tabId: TEST_TAB_ID,
    updateCellValue: vi.fn(),
    syncCellValue: vi.fn(),
    ...overrides,
  })

  render(<JsonCellEditor {...props} />)
  return props
}

describe('JsonCellEditor', () => {
  beforeEach(() => {
    blurHandler = null
    mutationObserverCallback = null
    mockDefineTheme.mockClear()
    mockSetTheme.mockClear()
    mockFocus.mockClear()
    mockDisposeBlur.mockClear()
    mockObserve.mockClear()
    mockDisconnect.mockClear()
    vi.stubGlobal('MutationObserver', MockMutationObserver)
    useThemeStore.setState({ theme: 'light', resolvedTheme: 'light', _previewSnapshot: null })
    applyResolvedTheme('light')
  })

  afterEach(() => {
    removeGlidePortal()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('pretty-prints the initial value and registers Monaco themes on mount', async () => {
    renderEditor()

    expect(screen.getByTestId('json-monaco')).toHaveValue('{\n  "alpha": 1\n}')
    expect(mockDefineTheme.mock.calls.map(([themeName]) => themeName)).toEqual([
      'precision-studio-dark',
      'precision-studio-light',
    ])
    expect(mockSetTheme).toHaveBeenCalledWith('precision-studio-light')
    expect(mockFocus).toHaveBeenCalled()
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
    blurHandler?.()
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
        columns={[{ title: 'payload', width: 120 }]}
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
      blurHandler?.()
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

  it('honors the typing activation seed for initial input', () => {
    renderEditor({
      row: { payload: '{"alpha":1}' },
      initialInputValue: '{',
      selectAllOnFocus: false,
    })

    expect(screen.getByTestId('json-monaco')).toHaveValue('{')
  })

  it('updates the Monaco theme when the document theme class changes', async () => {
    renderEditor()

    await act(async () => {
      applyResolvedTheme('dark')
      mutationObserverCallback?.([], {} as MutationObserver)
    })

    await waitFor(() => {
      expect(mockSetTheme).toHaveBeenCalledWith('precision-studio-dark')
    })
  })
})
