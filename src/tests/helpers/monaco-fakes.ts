import React from 'react'
import type * as monaco from 'monaco-editor'
import { vi, type MockInstance } from 'vitest'
import { EntityContextType, StmtContextType } from 'dt-sql-parser'
import type { CommonEntityContext } from 'monaco-sql-languages'
import * as SchemaMetadataCacheModule from '../../components/query-editor/schema-metadata-cache'
import type { SchemaCache } from '../../components/query-editor/schema-metadata-cache'
import type { CellEditorBaseProps } from '../../components/shared/grid-cell-editors'
import type { TableDataColumnMeta } from '../../types/schema'
import { makeTableColumnMeta } from './column-meta-fixtures'

const DEFAULT_MODEL_URI = 'inmemory://model/1'
const DEFAULT_STATEMENT_END_INDEX = 100
const DEFAULT_SCROLL_LINE_HEIGHT_PX = 20
const ALIAS_START_COLUMN_OFFSET = 2

export const MONACO_KEY_CODES = {
  F1: 59,
  F9: 78,
  F12: 81,
  KeyH: 38,
  KeyN: 49,
  KeyR: 48,
  KeyT: 52,
  Enter: 3,
  Tab: 2,
  Comma: 6,
} as const

export const MONACO_KEY_MODS = {
  CtrlCmd: 2048,
  Shift: 1024,
  Alt: 512,
  WinCtrl: 256,
} as const

export const DEFAULT_MONACO_SELECTION: {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
} = {
  startLineNumber: 1,
  startColumn: 1,
  endLineNumber: 1,
  endColumn: 1,
}

export const DEFAULT_MONACO_POSITION: {
  lineNumber: number
  column: number
} = {
  lineNumber: 1,
  column: 1,
}

export const EMPTY_SCHEMA_CACHE: SchemaCache = {
  status: 'empty',
  databases: [],
  tables: {},
  views: {},
  columns: {},
  routines: {},
  triggers: {},
  foreignKeys: {},
  indexes: {},
}

export function createFakeEditorScroll() {
  return {
    onDidScrollChange: vi.fn(() => ({ dispose: vi.fn() })),
    getTopForLineNumber: vi.fn((line: number) => line * DEFAULT_SCROLL_LINE_HEIGHT_PX),
    getScrollTop: vi.fn(() => 0),
  }
}

export interface FakeMonacoModelOptions {
  uri?: string
  versionId?: number
  selectedText?: string
  getOffsetAt?: (position: { lineNumber: number; column: number }) => number
}

export function makeFakeMonacoModel(text: string, options: FakeMonacoModelOptions = {}) {
  const lines = text.split('\n')
  const uriString = options.uri ?? DEFAULT_MODEL_URI
  const versionId = options.versionId ?? 1
  const selectedText = options.selectedText ?? ''

  return {
    uri: { toString: () => uriString },
    getVersionId: () => versionId,
    getValue: () => text,
    getValueInRange: () => selectedText,
    getLineCount: () => lines.length,
    getLineContent: (lineNumber: number) => lines[lineNumber - 1] ?? '',
    getLineLength: (lineNumber: number) => (lines[lineNumber - 1] ?? '').length,
    getOffsetAt:
      options.getOffsetAt ??
      ((position: { lineNumber: number; column: number }) => {
        let offset = 0
        for (let lineIndex = 0; lineIndex < position.lineNumber - 1; lineIndex += 1) {
          offset += lines[lineIndex].length + 1
        }
        return offset + position.column - 1
      }),
    getPositionAt: (offset: number) => {
      const clamped = Math.min(offset, text.length)
      let lineNumber = 1
      let lastNewline = -1
      for (let index = 0; index < clamped; index += 1) {
        if (text[index] === '\n') {
          lineNumber += 1
          lastNewline = index
        }
      }
      return { lineNumber: lineNumber, column: offset - lastNewline }
    },
    getWordUntilPosition: (position: { lineNumber: number; column: number }) => {
      const line = lines[position.lineNumber - 1] ?? ''
      const beforeCaret = line.substring(0, position.column - 1)
      const match = beforeCaret.match(/(\w*)$/)
      const word = match ? match[1] : ''
      return {
        word: word,
        startColumn: position.column - word.length,
        endColumn: position.column,
      }
    },
  }
}

export function makeMonacoTextModel(
  text: string,
  options: FakeMonacoModelOptions = {},
  overrides: Record<string, unknown> = {}
): monaco.editor.ITextModel {
  return {
    ...makeFakeMonacoModel(text, options),
    ...overrides,
  } as unknown as monaco.editor.ITextModel
}

export function makeMonacoPosition(lineNumber = 1, column = 1): monaco.Position {
  return { lineNumber: lineNumber, column: column } as unknown as monaco.Position
}

const SIGNATURE_HELP_INVOKE_KIND: monaco.languages.SignatureHelpTriggerKind = 1

export const EMPTY_SIGNATURE_HELP_CONTEXT: monaco.languages.SignatureHelpContext = {
  triggerKind: SIGNATURE_HELP_INVOKE_KIND,
  isRetrigger: false,
}

export function spyOnEmptySchemaCache() {
  const getCacheSpy = vi
    .spyOn(SchemaMetadataCacheModule, 'getCache')
    .mockReturnValue(EMPTY_SCHEMA_CACHE)
  const getPendingLoadSpy = vi
    .spyOn(SchemaMetadataCacheModule, 'getPendingLoad')
    .mockReturnValue(null)
  const loadCacheSpy = vi.spyOn(SchemaMetadataCacheModule, 'loadCache').mockResolvedValue(undefined)
  return {
    getCache: getCacheSpy,
    getPendingLoad: getPendingLoadSpy,
    loadCache: loadCacheSpy,
  }
}

type FunctionKeys<Target> = {
  [Key in keyof Target]: Target[Key] extends (...args: never[]) => unknown ? Key : never
}[keyof Target]

export function spiedFn<Namespace extends object, Key extends FunctionKeys<Namespace>>(
  namespace: Namespace,
  exportName: Key
): MockInstance {
  return vi.mocked(namespace[exportName] as (...args: unknown[]) => unknown)
}

export interface ParsedEntityOptions {
  text: string
  entityContextType?: EntityContextType
  aliasText?: string | null
  isContainCaret?: boolean
  stmtContextType?: StmtContextType
}

export function makeParsedEntity(options: ParsedEntityOptions): CommonEntityContext {
  const entity: CommonEntityContext = {
    entityContextType: options.entityContextType ?? EntityContextType.TABLE,
    text: options.text,
    position: {
      startIndex: 0,
      endIndex: options.text.length,
      line: 1,
      startColumn: 1,
      endColumn: options.text.length + 1,
      startTokenIndex: 0,
      endTokenIndex: 0,
    },
    belongStmt: {
      stmtContextType: options.stmtContextType ?? StmtContextType.SELECT_STMT,
      position: {
        startIndex: 0,
        endIndex: DEFAULT_STATEMENT_END_INDEX,
        startLine: 1,
        endLine: 1,
        startColumn: 1,
        endColumn: DEFAULT_STATEMENT_END_INDEX,
        startTokenIndex: 0,
        endTokenIndex: 0,
      },
      rootStmt: null,
      parentStmt: null,
      isContainCaret: options.isContainCaret ?? false,
      scopeDepth: 0,
      text: options.text,
    },
    isAccessible: true,
    relatedEntities: null,
    _comment: null,
  }

  if (options.aliasText) {
    const aliasStartColumn = options.text.length + ALIAS_START_COLUMN_OFFSET
    entity._alias = {
      text: options.aliasText,
      line: 1,
      startIndex: 0,
      endIndex: options.aliasText.length,
      startColumn: aliasStartColumn,
      endColumn: aliasStartColumn + options.aliasText.length,
    }
  }

  return entity
}

export function makeCellEditorProps(
  overrides: Partial<CellEditorBaseProps> = {}
): CellEditorBaseProps & { isNullable: boolean; columnMeta: TableDataColumnMeta } {
  return {
    row: { col_0: 1, col_1: 'original' },
    column: { key: 'col_1' },
    onRowChange: vi.fn(),
    onClose: vi.fn(),
    isNullable: true,
    columnMeta: makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
    ...overrides,
  }
}

export interface RichMonacoEditorMockOptions {
  editorInstance: Record<string, unknown>
  defineTheme?: ReturnType<typeof vi.fn>
  setTheme?: ReturnType<typeof vi.fn>
  onRenderProps?: (props: Record<string, unknown>) => void
  readOnly?: boolean
}

export function createMonacoEditorFake(overrides: Record<string, unknown> = {}) {
  return {
    focus: vi.fn(),
    layout: vi.fn(),
    setPosition: vi.fn(),
    revealPositionInCenter: vi.fn(),
    getSelection: vi.fn(() => ({ ...DEFAULT_MONACO_SELECTION })),
    onDidChangeCursorPosition: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeCursorSelection: vi.fn(() => ({ dispose: vi.fn() })),
    onDidChangeModelContent: vi.fn(() => ({ dispose: vi.fn() })),
    onDidDispose: vi.fn(),
    getModel: vi.fn<() => ReturnType<typeof makeFakeMonacoModel> | null>(() =>
      makeFakeMonacoModel('SELECT 1')
    ),
    getContainerDomNode: () => document.createElement('div'),
    addCommand: vi.fn(),
    addAction: vi.fn(() => ({ dispose: vi.fn() })),
    getPosition: vi.fn(() => ({ ...DEFAULT_MONACO_POSITION })),
    getAction: vi.fn(() => null),
    updateOptions: vi.fn(),
    createDecorationsCollection: vi.fn(() => ({ set: vi.fn(), clear: vi.fn() })),
    ...overrides,
  }
}

export function createRichMonacoEditorMock(options: RichMonacoEditorMockOptions) {
  const defineTheme = options.defineTheme ?? vi.fn()
  const setTheme = options.setTheme ?? vi.fn()
  return function RichMonacoEditorMock(props: Record<string, unknown>) {
    options.onRenderProps?.(props)
    const onMountRef = React.useRef(props.onMount)
    React.useEffect(() => {
      const onMount = onMountRef.current as
        ((editor: Record<string, unknown>, monaco: Record<string, unknown>) => void) | undefined
      onMount?.(options.editorInstance, {
        editor: { defineTheme: defineTheme, setTheme: setTheme },
        languages: {},
        KeyCode: MONACO_KEY_CODES,
        KeyMod: MONACO_KEY_MODS,
      })
    }, [])

    if (options.readOnly) {
      return React.createElement('textarea', {
        'data-testid': 'monaco-editor',
        value: (props.value as string) ?? '',
        readOnly: true,
      })
    }

    return React.createElement('textarea', {
      'data-testid': 'monaco-editor',
      value: (props.value as string) ?? '',
      onChange: (event: { target: { value: string } }) => {
        const handleValueChange = props.onChange as
          ((value: string | undefined) => void) | undefined
        handleValueChange?.(event.target.value)
      },
    })
  }
}
