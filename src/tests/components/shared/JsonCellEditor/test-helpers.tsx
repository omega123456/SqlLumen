import { render } from '@testing-library/react'
import { type ComponentProps, useEffect } from 'react'
import { vi } from 'vitest'
import { GridCellKind } from '@glideapps/glide-data-grid'
import * as MonacoEditorReactModule from '@monaco-editor/react'
import type { EditorProps } from '@monaco-editor/react'
import { applyResolvedTheme } from '../../../../lib/theme-tokens'
import { useThemeStore } from '../../../../stores/theme-store'
import JsonCellEditor from '../../../../components/shared/JsonCellEditor'
import type { GlideEditableTextCell } from '../../../../components/shared/glide/glide-editors'
import type { GridColumn } from '../../../../components/shared/glide/glide-grid-types'
import { removeGlidePortal } from '../../../helpers/glide-grid-harness'
import { makeCellEditorProps, MONACO_KEY_CODES } from '../../../helpers/monaco-fakes'
import { TEST_TAB_ID } from '../../../helpers/test-constants'

export const mockDefineTheme = vi.fn()
export const mockSetTheme = vi.fn()
export const mockFocus = vi.fn()
export const mockDisposeBlur = vi.fn()
export const mockObserve = vi.fn()
export const mockDisconnect = vi.fn()

export const FIRST_CELL = { idx: 0, rowIdx: 0 }

export const JSON_GRID_COLUMN: GridColumn<unknown> = { key: 'payload', name: 'payload' }

export const JSON_GRID_ROW = { payload: '{"alpha":1}' }

export const JSON_GRID_CELL: GlideEditableTextCell = {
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

interface JsonMonacoCapturedCallbacks {
  blurHandler: (() => void) | null
  mutationObserverCallback: MutationCallback | null
}

export const capturedCallbacks: JsonMonacoCapturedCallbacks = {
  blurHandler: null,
  mutationObserverCallback: null,
}

class MockMutationObserver {
  constructor(callback: MutationCallback) {
    capturedCallbacks.mutationObserverCallback = callback
  }

  observe = mockObserve
  disconnect = mockDisconnect
}

function createJsonMonacoEditorMock() {
  return function MockMonacoEditor({ value, onChange, onMount }: EditorProps) {
    useEffect(() => {
      if (!onMount) {
        return
      }

      const editor = {
        focus: mockFocus,
        addCommand: vi.fn(),
        onDidBlurEditorWidget: (callback: () => void) => {
          capturedCallbacks.blurHandler = callback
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
        KeyCode: { F1: MONACO_KEY_CODES.F1 },
      }

      Reflect.apply(onMount, undefined, [editor, monaco])
    }, [onMount])

    return (
      <textarea
        data-testid="json-monaco"
        value={value ?? ''}
        onChange={(event) => {
          if (onChange) {
            Reflect.apply(onChange, undefined, [event.target.value])
          }
        }}
        onBlur={() => capturedCallbacks.blurHandler?.()}
      />
    )
  }
}

function resetJsonMonacoFake(): void {
  capturedCallbacks.blurHandler = null
  capturedCallbacks.mutationObserverCallback = null
  mockDefineTheme.mockClear()
  mockSetTheme.mockClear()
  mockFocus.mockClear()
  mockDisposeBlur.mockClear()
  mockObserve.mockClear()
  mockDisconnect.mockClear()
}

export function setUpJsonCellEditorTest(): void {
  resetJsonMonacoFake()
  vi.spyOn(MonacoEditorReactModule, 'default').mockImplementation(createJsonMonacoEditorMock())
  vi.stubGlobal('MutationObserver', MockMutationObserver)
  useThemeStore.setState({ theme: 'light', resolvedTheme: 'light', _previewSnapshot: null })
  applyResolvedTheme('light')
}

export function renderEditor(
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

export function tearDownJsonCellEditorTest(): void {
  removeGlidePortal()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
}
