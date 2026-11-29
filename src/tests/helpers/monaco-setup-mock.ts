import React, { useEffect } from 'react'
import { vi } from 'vitest'
import { createFakeEditorScroll } from './monaco-fakes'

const VIEW_ZONE_ID_RADIX = 36
const VIEW_ZONE_ID_SLICE_START = 2
const VIEW_ZONE_ID_SLICE_END = 9

type MockModel = {
  original: { getValue: () => string }
  modified: { getValue: () => string }
} | null

interface ViewZoneSpec {
  domNode: HTMLElement
}

interface ViewZoneAccessor {
  addZone: (zone: ViewZoneSpec) => string
  removeZone: (id: string) => void
  layoutZone: ReturnType<typeof vi.fn>
}

type ViewZoneCallback = (accessor: ViewZoneAccessor) => void

class HostElementHolder {
  element: HTMLDivElement | null = null

  attach = (element: HTMLDivElement | null) => {
    this.element = element
  }
}

function createViewZoneRunner(hostHolder: HostElementHolder) {
  const zoneDomById = new Map<string, HTMLElement>()
  return (callback: ViewZoneCallback) => {
    const accessor: ViewZoneAccessor = {
      addZone: (zone: ViewZoneSpec) => {
        const idSuffix = Math.random()
          .toString(VIEW_ZONE_ID_RADIX)
          .slice(VIEW_ZONE_ID_SLICE_START, VIEW_ZONE_ID_SLICE_END)
        const id = `mock-view-zone-${idSuffix}`
        zoneDomById.set(id, zone.domNode)
        const host = hostHolder.element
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

function createMockOriginalEditor(hostHolder: HostElementHolder) {
  const runOriginalViewZones = createViewZoneRunner(hostHolder)
  return {
    ...createFakeEditorScroll(),
    changeViewZones: vi.fn((callback: ViewZoneCallback) => {
      runOriginalViewZones(callback)
    }),
  }
}

function createMockModifiedEditor(hostHolder: HostElementHolder) {
  const runModifiedViewZones = createViewZoneRunner(hostHolder)
  return {
    ...createFakeEditorScroll(),
    addContentWidget: vi.fn((widget: { getDomNode: () => HTMLElement }) => {
      const node = widget.getDomNode()
      const host = hostHolder.element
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
}

interface MockDiffEditorRef {
  _model: MockModel
  setModel: (model: MockModel) => void
  onDidUpdateDiff: (listener: () => void) => { dispose: () => void }
  getLineChanges: () => null
  getOriginalEditor: () => ReturnType<typeof createMockOriginalEditor>
  getModifiedEditor: () => ReturnType<typeof createMockModifiedEditor>
}

function createMockDiffEditorRef(hostHolder: HostElementHolder): MockDiffEditorRef {
  const mockOriginalEditor = createMockOriginalEditor(hostHolder)
  const mockModifiedEditor = createMockModifiedEditor(hostHolder)
  const editorRef: MockDiffEditorRef = {
    _model: null,
    setModel: (model: MockModel) => {
      editorRef._model = model
    },
    onDidUpdateDiff: vi.fn(() => ({ dispose: vi.fn() })),
    getLineChanges: vi.fn(() => null),
    getOriginalEditor: vi.fn(() => mockOriginalEditor),
    getModifiedEditor: vi.fn(() => mockModifiedEditor),
  }
  return editorRef
}

function MockMonacoEditor(props: Record<string, unknown>) {
  return React.createElement('textarea', {
    'data-testid': 'monaco-editor',
    value: (props.value as string) ?? '',
    onChange: (event: { target: { value: string } }) => {
      const handleChange = props.onChange as ((value: string | undefined) => void) | undefined
      handleChange?.(event.target.value)
    },
  })
}

function MockMonacoDiffEditor(props: Record<string, unknown>) {
  const onMount = props.onMount as ((editor: unknown) => void) | undefined
  const [hostHolder] = React.useState(() => new HostElementHolder())
  const [diffEditor] = React.useState(() => createMockDiffEditorRef(hostHolder))

  useEffect(() => {
    onMount?.(diffEditor)
  }, [onMount, diffEditor])

  return React.createElement('div', {
    ref: hostHolder.attach,
    'data-testid': 'mock-diff-editor',
    'data-original': (props.original as string) ?? '',
    'data-modified': (props.modified as string) ?? '',
  })
}

export function createMonacoReactModuleMock() {
  return {
    default: MockMonacoEditor,
    DiffEditor: MockMonacoDiffEditor,
    useMonaco: () => null,
    loader: {
      init: () => Promise.resolve(),
      config: () => {},
    },
  }
}
