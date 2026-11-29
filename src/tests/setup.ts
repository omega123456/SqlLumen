import '@testing-library/jest-dom/vitest'
import 'jest-canvas-mock'
import { act, cleanup } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, vi } from 'vitest'

import { setupIpc } from './ipc-mock'
import { clearAllResultWindows } from '../lib/result-window-cache'

/** React 19 + Vitest: known stray act() warnings from long-lived async test-only mocks. */
const FILTERED_ACT_NOISE_PATTERNS = [
  /An update to RunningIndicator inside a test was not wrapped in act/i,
  /An update to ForwardRef\(CanvasBaseGridViewInner\) inside a test was not wrapped in act/i,
  /An update to ResultPanel inside a test was not wrapped in act/i,
]

function isFilteredActNoise(value: unknown): value is string {
  return (
    typeof value === 'string' && FILTERED_ACT_NOISE_PATTERNS.some((pattern) => pattern.test(value))
  )
}
const originalConsoleError = console.error
console.error = (...args: Parameters<typeof console.error>) => {
  if (args.some((argument) => isFilteredActNoise(argument))) {
    return
  }
  originalConsoleError.apply(console, args)
}

const VIEW_ZONE_ID_RADIX = 36
const VIEW_ZONE_ID_SLICE_START = 2
const VIEW_ZONE_ID_SLICE_END = 9

type StderrCallback = (error?: Error | null) => void

function decodeStderrChunk(chunk: string | Uint8Array): string {
  if (typeof chunk === 'string') return chunk
  if (Buffer.isBuffer(chunk)) return chunk.toString('utf8')
  return new TextDecoder().decode(chunk)
}

function invokeWriteCompletion(
  encodingOrCallback?: BufferEncoding | StderrCallback,
  callback?: StderrCallback
): void {
  if (typeof encodingOrCallback === 'function') {
    encodingOrCallback()
    return
  }
  if (typeof callback === 'function') {
    callback()
  }
}

// Under v8 coverage, some act() warnings still reach stderr; filter the same lines as console.error above.
const originalStderrWrite = process.stderr.write.bind(process.stderr)
process.stderr.write = (
  chunk: string | Uint8Array,
  encoding?: BufferEncoding | StderrCallback,
  callback?: StderrCallback
) => {
  if (isFilteredActNoise(decodeStderrChunk(chunk))) {
    invokeWriteCompletion(encoding, callback)
    return true
  }
  if (typeof encoding === 'function') {
    return originalStderrWrite(chunk, encoding)
  }
  return originalStderrWrite(chunk, encoding, callback)
}

// Register IPC mock hooks (beforeEach + afterEach) for all tests.
setupIpc()

// ---------------------------------------------------------------------------
// Monaco Editor mocks for Vitest (jsdom doesn't support Monaco workers)
// ---------------------------------------------------------------------------

vi.mock('monaco-editor', () => ({
  editor: {
    create: vi.fn(() => ({
      getValue: vi.fn(() => ''),
      setValue: vi.fn(),
      getModel: vi.fn(() => null),
      onDidChangeModelContent: vi.fn(() => ({ dispose: vi.fn() })),
      onDidChangeCursorPosition: vi.fn(() => ({ dispose: vi.fn() })),
      dispose: vi.fn(),
      layout: vi.fn(),
      focus: vi.fn(),
      setPosition: vi.fn(),
      getPosition: vi.fn(() => ({ lineNumber: 1, column: 1 })),
    })),
    defineTheme: vi.fn(),
    setTheme: vi.fn(),
    createModel: vi.fn(() => ({
      dispose: vi.fn(),
      getValue: vi.fn(() => ''),
      setValue: vi.fn(),
    })),
    setModelLanguage: vi.fn(),
    EditorOption: {},
    onDidCreateEditor: vi.fn(() => ({ dispose: vi.fn() })),
    onWillDisposeModel: vi.fn(() => ({ dispose: vi.fn() })),
    setModelMarkers: vi.fn(),
    registerCommand: vi.fn(),
  },
  MarkerSeverity: { Warning: 4 },
  languages: {
    register: vi.fn(),
    setMonarchTokensProvider: vi.fn(),
    registerCompletionItemProvider: vi.fn(() => ({ dispose: vi.fn() })),
    registerSignatureHelpProvider: vi.fn(() => ({ dispose: vi.fn() })),
    registerCodeLensProvider: vi.fn(() => ({ dispose: vi.fn() })),
    registerDocumentSemanticTokensProvider: vi.fn(() => ({ dispose: vi.fn() })),
    onLanguage: vi.fn(() => ({ dispose: vi.fn() })),
    CompletionItemKind: {
      Keyword: 14,
      Class: 5,
      Field: 4,
      Module: 8,
      Function: 2,
      Text: 1,
      Snippet: 27,
    },
    CompletionItemInsertTextRule: {
      InsertAsSnippet: 4,
    },
  },
  Emitter: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.event = vi.fn()
    this.fire = vi.fn()
    this.dispose = vi.fn()
  }),
  Range: vi.fn(),
  KeyMod: { CtrlCmd: 2048 },
  KeyCode: { F5: 63 },
}))

// ---------------------------------------------------------------------------
// monaco-sql-languages mocks (its fillers import a Monaco path Vitest cannot resolve)
// ---------------------------------------------------------------------------

vi.mock('monaco-sql-languages/esm/_.contribution.js', () => ({
  registerLanguage: vi.fn(),
}))

vi.mock('monaco-sql-languages/esm/monaco.contribution.js', () => ({
  LanguageServiceDefaultsImpl: vi.fn().mockImplementation(function (
    this: Record<string, unknown>,
    languageId: string,
    modeConfiguration: unknown
  ) {
    this.languageId = languageId
    this.modeConfiguration = modeConfiguration
  }),
  modeConfigurationDefault: {
    completionItems: { enable: true, snippets: [], triggerCharacters: ['.', ' '] },
    diagnostics: true,
    format: { enable: false },
  },
}))

vi.mock('monaco-sql-languages/esm/workerManager.js', () => ({
  WorkerManager: vi.fn().mockImplementation(function (this: Record<string, unknown>) {
    this.getLanguageServiceWorker = vi.fn()
    this.dispose = vi.fn()
  }),
}))

vi.mock('monaco-sql-languages/esm/languageFeatures.js', () => ({
  DiagnosticsAdapter: vi.fn(),
  CompletionAdapter: vi.fn(),
}))

vi.mock('dt-sql-parser', () => ({
  EntityContextType: {
    CATALOG: 'catalog',
    CATALOG_CREATE: 'catalogCreate',
    DATABASE: 'database',
    DATABASE_CREATE: 'databaseCreate',
    TABLE: 'table',
    TABLE_CREATE: 'tableCreate',
    VIEW: 'view',
    VIEW_CREATE: 'viewCreate',
    FUNCTION: 'function',
    FUNCTION_CREATE: 'functionCreate',
    PROCEDURE: 'procedure',
    PROCEDURE_CREATE: 'procedureCreate',
    COLUMN: 'column',
    COLUMN_CREATE: 'columnCreate',
    QUERY_RESULT: 'queryResult',
  },
  StmtContextType: {
    COMMON_STMT: 'commonStmt',
    CREATE_CATALOG_STMT: 'createCatalogStmt',
    CREATE_DATABASE_STMT: 'createDatabaseStmt',
    CREATE_TABLE_STMT: 'createTableStmt',
    CREATE_VIEW_STMT: 'createViewStmt',
    SELECT_STMT: 'selectStmt',
    INSERT_STMT: 'insertStmt',
    CREATE_FUNCTION_STMT: 'createFunctionStmt',
    ALTER_TABLE_STMT: 'alterTableStmt',
  },
}))

// ---------------------------------------------------------------------------
// react-markdown + rehype/remark mocks (ESM-only packages)
// ---------------------------------------------------------------------------

vi.mock('react-markdown', async () => {
  const React = await import('react')
  return {
    default: ({
      children,
    }: {
      children: string
      remarkPlugins?: unknown[]
      rehypePlugins?: unknown[]
      components?: Record<string, unknown>
    }) => {
      return React.createElement('div', { 'data-testid': 'markdown' }, children)
    },
  }
})

vi.mock('remark-gfm', () => ({ default: () => {} }))
vi.mock('rehype-highlight', () => ({ default: () => {} }))

vi.mock('@monaco-editor/react', async () => {
  const React = await import('react')
  const { createFakeEditorScroll } = await import('./helpers/monaco-fakes')
  return {
    default: (props: Record<string, unknown>) => {
      return React.createElement('textarea', {
        'data-testid': 'monaco-editor',
        value: (props.value as string) ?? '',
        onChange: (event: { target: { value: string } }) => {
          const handleChange = props.onChange as ((value: string | undefined) => void) | undefined
          handleChange?.(event.target.value)
        },
      })
    },
    DiffEditor: (props: Record<string, unknown>) => {
      const onMount = props.onMount as ((editor: unknown) => void) | undefined
      const hostRef = React.useRef<HTMLDivElement | null>(null)
      type MockModel = {
        original: { getValue: () => string }
        modified: { getValue: () => string }
      } | null

      type ViewZoneSpec = {
        domNode: HTMLElement
      }
      type ViewZoneAccessor = {
        addZone: (zone: ViewZoneSpec) => string
        removeZone: (id: string) => void
        layoutZone: ReturnType<typeof vi.fn>
      }
      type ViewZoneCallback = (accessor: ViewZoneAccessor) => void

      const createViewZoneRunner = () => {
        const zoneDomById = new Map<string, HTMLElement>()
        return (callback: ViewZoneCallback) => {
          const accessor: ViewZoneAccessor = {
            addZone: (zone: ViewZoneSpec) => {
              const idSuffix = Math.random()
                .toString(VIEW_ZONE_ID_RADIX)
                .slice(VIEW_ZONE_ID_SLICE_START, VIEW_ZONE_ID_SLICE_END)
              const id = `mock-view-zone-${idSuffix}`
              zoneDomById.set(id, zone.domNode)
              const host = hostRef.current
              if (host) {
                host.appendChild(zone.domNode)
              }
              return id
            },
            removeZone: (id: string) => {
              const node = zoneDomById.get(id)
              node?.remove()
              zoneDomById.delete(id)
            },
            layoutZone: vi.fn(),
          }
          callback(accessor)
        }
      }

      const runOriginalViewZones = createViewZoneRunner()
      const runModifiedViewZones = createViewZoneRunner()

      const mockOriginalEditor = {
        ...createFakeEditorScroll(),
        changeViewZones: vi.fn((callback: ViewZoneCallback) => {
          runOriginalViewZones(callback)
        }),
      }

      const mockModifiedEditor = {
        ...createFakeEditorScroll(),
        addContentWidget: vi.fn((widget: { getDomNode: () => HTMLElement }) => {
          const node = widget.getDomNode()
          const host = hostRef.current
          if (host) {
            host.appendChild(node)
          }
        }),
        removeContentWidget: vi.fn((widget: { getDomNode: () => HTMLElement }) => {
          widget.getDomNode().remove()
        }),
        layoutContentWidget: vi.fn(),
        changeViewZones: vi.fn((callback: ViewZoneCallback) => {
          runModifiedViewZones(callback)
        }),
      }

      type EditorRef = {
        _model: MockModel
        setModel: (model: MockModel) => void
        onDidUpdateDiff: (listener: () => void) => { dispose: () => void }
        getLineChanges: () => null
        getOriginalEditor: () => typeof mockOriginalEditor
        getModifiedEditor: () => typeof mockModifiedEditor
      }

      const editorRef = React.useRef<EditorRef | null>(null)

      if (editorRef.current === null) {
        const ref: EditorRef = {
          _model: null,
          setModel: (model: MockModel) => {
            ref._model = model
          },
          onDidUpdateDiff: vi.fn(() => ({ dispose: vi.fn() })),
          getLineChanges: vi.fn(() => null),
          getOriginalEditor: vi.fn(() => mockOriginalEditor),
          getModifiedEditor: vi.fn(() => mockModifiedEditor),
        }

        editorRef.current = ref
      }

      useEffect(() => {
        if (onMount && editorRef.current) {
          onMount(editorRef.current)
        }
      }, [onMount])

      return React.createElement('div', {
        ref: (element: HTMLDivElement | null) => {
          hostRef.current = element
        },
        'data-testid': 'mock-diff-editor',
        'data-original': (props.original as string) ?? '',
        'data-modified': (props.modified as string) ?? '',
      })
    },
    useMonaco: () => null,
    loader: {
      init: () => Promise.resolve(),
      config: () => {},
    },
  }
})

// ---------------------------------------------------------------------------
// Polyfills for jsdom
// ---------------------------------------------------------------------------

// Polyfill ResizeObserver for jsdom (needed by react-resizable-panels)
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

// Polyfill matchMedia for jsdom (needed by theme store)
if (typeof window.matchMedia === 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// Polyfill HTMLDialogElement methods for jsdom (needed by ConnectionDialog)
if (typeof HTMLDialogElement !== 'undefined') {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    }
  }
}

// Polyfill Element.scrollIntoView for jsdom (needed by auto-scroll in AI panel)
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function () {}
}

// Polyfill Element.setPointerCapture for jsdom (needed by table designer row drag)
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = function () {}
}

// Polyfill navigator.clipboard for jsdom (needed by copy-to-clipboard flows)
if (typeof navigator.clipboard === 'undefined') {
  Object.defineProperty(navigator, 'clipboard', {
    writable: true,
    configurable: true,
    value: {
      writeText: vi.fn(() => Promise.resolve()),
      readText: vi.fn(() => Promise.resolve('')),
    },
  })
}

afterEach(() => {
  act(() => {
    cleanup()
  })
  // The result page cache is a module-level singleton: start every test empty.
  clearAllResultWindows()
})
