import { describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { GridCellKind } from '@glideapps/glide-data-grid'
import { requireDefined } from '../../../../helpers/assertion-utils'
import {
  getGlideEditor,
  wrapEditorAsGlideOverlay,
  type GlideEditableTextCell,
} from '../../../../../components/shared/glide/glide-editors'
import type { CellEditorBaseProps } from '../../../../../components/shared/grid-cell-editors'
import {
  LARGE_VIEWPORT_HEIGHT,
  MEDIUM_VIEWPORT_HEIGHT,
  MOVE_TO_PREVIOUS_CELL,
  TALL_VIEWPORT_HEIGHT,
} from './glide-editors.expected'

type OverlayEditorComponent = ComponentType<Record<string, unknown>>

function requireGlideEditorComponent(
  editorConfig: ReturnType<typeof getGlideEditor>
): OverlayEditorComponent {
  const resolved = requireDefined(editorConfig, 'glide editor config')
  if (typeof resolved === 'function') {
    return resolved as unknown as OverlayEditorComponent
  }
  return resolved.editor as unknown as OverlayEditorComponent
}

function SampleOverlayEditor(props: CellEditorBaseProps) {
  return (
    <div>
      <button type="button" onClick={() => props.onRowChange({ [props.column.key]: 'next' })}>
        edit {props.column.key}
      </button>
      <button type="button" onClick={() => props.onRowChange({ [props.column.key]: null })}>
        clear {props.column.key}
      </button>
      <button type="button" onClick={() => props.onClose(false)}>
        cancel
      </button>
      <button type="button" onClick={() => props.onClose()}>
        commit
      </button>
    </div>
  )
}

describe('wrapEditorAsGlideOverlay multiline and keyboard editing', () => {
  it('uses a taller textarea overlay for MySQL long-text columns', () => {
    vi.stubGlobal('innerHeight', MEDIUM_VIEWPORT_HEIGHT)
    const editorConfig = getGlideEditor(
      { key: 'notes', name: 'Notes', dataType: 'LONGTEXT' },
      'text'
    )

    expect(editorConfig).toMatchObject({
      editor: expect.any(Function),
    })

    const Editor = requireGlideEditorComponent(editorConfig)
    expect(Editor).toBeDefined()

    render(
      <Editor
        target={{ x: 0, y: 0, width: 120, height: 32 }}
        value={{
          kind: GridCellKind.Text,
          data: 'alpha',
          displayData: 'alpha',
          copyData: 'alpha',
          allowOverlay: true,
          readonly: false,
          glideEditorData: {
            row: { notes: 'alpha' },
            columnKey: 'notes',
            isNullable: true,
          },
        }}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByTestId('glide-textarea-editor')).toHaveStyle({ height: '450px' })
    expect(screen.getByRole('textbox')).toHaveAttribute('rows', '6')
  })

  it('caps multiline overlay height at 500px', () => {
    vi.stubGlobal('innerHeight', TALL_VIEWPORT_HEIGHT)
    const editorConfig = getGlideEditor(
      { key: 'notes', name: 'Notes', dataType: 'LONGTEXT' },
      'text'
    )
    const Editor = requireGlideEditorComponent(editorConfig)

    render(
      <Editor
        target={{ x: 0, y: 0, width: 120, height: 32 }}
        value={{
          kind: GridCellKind.Text,
          data: 'alpha',
          displayData: 'alpha',
          copyData: 'alpha',
          allowOverlay: true,
          readonly: false,
          glideEditorData: {
            row: { notes: 'alpha' },
            columnKey: 'notes',
            isNullable: true,
          },
        }}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByTestId('glide-textarea-editor')).toHaveStyle({ height: '500px' })
  })

  it('routes json editor types to the dedicated overlay shell', () => {
    vi.stubGlobal('innerHeight', LARGE_VIEWPORT_HEIGHT)
    const editorConfig = getGlideEditor(
      { key: 'payload', name: 'Payload', dataType: 'JSON' },
      'json'
    )
    const Editor = requireGlideEditorComponent(editorConfig)

    render(
      <Editor
        target={{ x: 0, y: 0, width: 120, height: 32 }}
        value={{
          kind: GridCellKind.Text,
          data: '{"ok":true}',
          displayData: '{"ok":true}',
          copyData: '{"ok":true}',
          allowOverlay: true,
          readonly: false,
          glideEditorData: {
            row: { payload: '{"ok":true}' },
            columnKey: 'payload',
            isNullable: true,
          },
        }}
        onChange={vi.fn()}
        onFinishedEditing={vi.fn()}
      />
    )

    expect(screen.getByTestId('glide-json-editor')).toBeInTheDocument()
    expect(screen.getByTestId('glide-json-editor')).toHaveStyle({
      width: '380px',
      height: '400px',
    })
  })

  it('commits multiline editors on Enter and keeps Shift+Enter for new lines', () => {
    const editorConfig = getGlideEditor(
      { key: 'notes', name: 'Notes', dataType: 'MEDIUMTEXT' },
      'text'
    )
    const Editor = requireGlideEditorComponent(editorConfig)
    const onFinishedEditing = vi.fn()

    render(
      <Editor
        target={{ x: 0, y: 0, width: 120, height: 32 }}
        value={{
          kind: GridCellKind.Text,
          data: 'alpha',
          displayData: 'alpha',
          copyData: 'alpha',
          allowOverlay: true,
          readonly: false,
          glideEditorData: {
            row: { notes: 'alpha' },
            columnKey: 'notes',
            isNullable: true,
          },
        }}
        onChange={vi.fn()}
        onFinishedEditing={onFinishedEditing}
      />
    )

    const textarea = screen.getByRole('textbox')
    fireEvent.change(textarea, { target: { value: 'alpha\nbeta' } })
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true })
    expect(onFinishedEditing).not.toHaveBeenCalled()
    fireEvent.keyDown(textarea, { key: 'Enter' })
    expect(onFinishedEditing).toHaveBeenCalledWith(
      expect.objectContaining({ data: 'alpha\nbeta', displayData: 'alpha\nbeta' }),
      undefined
    )
  })

  it('commits single-line editors on Tab and moves to the next or previous column', () => {
    const editorConfig = getGlideEditor({ key: 'name', name: 'Name', dataType: 'VARCHAR' }, 'text')
    const Editor = requireGlideEditorComponent(editorConfig)
    const onFinishedEditing = vi.fn()
    const value: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: 'alpha',
      displayData: 'alpha',
      copyData: 'alpha',
      allowOverlay: true,
      readonly: false,
      glideEditorData: { row: { name: 'alpha' }, columnKey: 'name', isNullable: false },
    }
    const renderEditor = () =>
      render(
        <Editor
          target={{ x: 0, y: 0, width: 120, height: 32 }}
          value={value}
          onChange={vi.fn()}
          onFinishedEditing={onFinishedEditing}
        />
      )

    renderEditor()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'beta' } })
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab' })
    expect(onFinishedEditing).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: 'beta' }),
      [1, 0]
    )

    cleanup()
    renderEditor()
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', shiftKey: true })
    expect(onFinishedEditing).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: 'alpha' }),
      MOVE_TO_PREVIOUS_CELL
    )
  })
})

describe('Glide editor adapters', () => {
  it('wraps vendor-neutral editors as Glide overlays and forwards changes, cancel, and commit', () => {
    const Overlay = wrapEditorAsGlideOverlay(SampleOverlayEditor)
    const onChange = vi.fn()
    cleanup()
    const editableValue: GlideEditableTextCell = {
      kind: GridCellKind.Text,
      data: 'old',
      displayData: 'old',
      allowOverlay: true,
      glideEditorData: { row: { name: 'old' }, columnKey: 'name', isNullable: false },
    }
    render(
      <Overlay
        target={{ x: 0, y: 0, width: 120, height: 24 }}
        value={editableValue}
        onChange={onChange}
        onFinishedEditing={vi.fn()}
      />
    )
    screen.getByRole('button', { name: 'edit name' }).click()
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ data: 'next', displayData: 'next' })
    )
    screen.getByRole('button', { name: 'clear name' }).click()
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ data: '', displayData: 'NULL', copyData: 'NULL' })
    )

    const onFinishedEditing = vi.fn()
    cleanup()
    render(
      <Overlay
        target={{ x: 0, y: 0, width: 120, height: 24 }}
        value={{ kind: GridCellKind.Boolean, data: true, allowOverlay: false }}
        onChange={vi.fn()}
        onFinishedEditing={onFinishedEditing}
      />
    )
    expect(screen.queryByRole('button', { name: /edit/ })).not.toBeInTheDocument()

    render(
      <Overlay
        target={{ x: 0, y: 0, width: 120, height: 24 }}
        value={editableValue}
        onChange={vi.fn()}
        onFinishedEditing={onFinishedEditing}
      />
    )
    screen.getByRole('button', { name: 'cancel' }).click()
    expect(onFinishedEditing).toHaveBeenCalledWith(undefined, undefined)
    screen.getByRole('button', { name: 'edit name' }).click()
    screen.getByRole('button', { name: 'commit' }).click()
    expect(onFinishedEditing).toHaveBeenCalledWith(
      expect.objectContaining({ data: 'next' }),
      undefined
    )
  })

  it('resolves editor configs by editor type', () => {
    expect(getGlideEditor({ key: 'x', name: 'X' }, 'none')).toBeNull()
    for (const editorType of ['datetime', 'text'] as const) {
      const editorConfig = getGlideEditor({ key: 'x', name: 'X' }, editorType)
      expect(editorConfig).toMatchObject({
        editor: expect.any(Function),
      })
      expect(editorConfig).not.toHaveProperty('disablePadding')
      expect(editorConfig).not.toHaveProperty('disableStyling')
    }

    expect(getGlideEditor({ key: 'x', name: 'X' }, 'enum')).toBeNull()
    expect(
      getGlideEditor(
        {
          key: 'x',
          name: 'X',
          foreignKey: {
            columnName: 'x',
            referencedDatabase: 'app',
            referencedTable: 'lookup',
            referencedColumn: 'id',
            constraintName: 'fk_lookup_x',
          },
        },
        'enum'
      )
    ).toBeNull()
  })
})
