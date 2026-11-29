import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { QueryEditorTab } from '../../../components/query-editor/QueryEditorTab'
import { useQueryStore } from '../../../stores/query-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useAiStore } from '../../../stores/ai-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { makeAiTabState } from '../../helpers/ai-test-utils'
import { silenceConsole } from '../../helpers/console-test-utils'
import {
  createMonacoEditorFake,
  createRichMonacoEditorMock,
  spyOnEmptySchemaCache,
} from '../../helpers/monaco-fakes'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'
import { queryTab } from '../../helpers/workspace-tab-fixtures'
import { AiDiffBridgeProvider } from '../../../components/query-editor/ai-diff-bridge-context'
import { WorkspaceBody } from '../../../components/layout/WorkspaceBody'
import { useToastStore } from '../../../stores/toast-store'
import * as CompletionServiceModule from '../../../components/query-editor/completion-service'
import * as MonacoEditorReactModule from '@monaco-editor/react'

const emptyAiTabState = makeAiTabState
const mockTab = queryTab(TEST_TAB_ID, 'Query 1')
const AI_ENABLED_SETTING_KEY = 'ai.enabled'
const WORKSPACE_VIEWPORT_HEIGHT_PX = 400

function installEditorSpies(editorInstance: Record<string, unknown>, readOnly = false): void {
  vi.spyOn(MonacoEditorReactModule, 'default').mockImplementation(
    createRichMonacoEditorMock({ editorInstance: editorInstance, readOnly: readOnly })
  )
  spyOnEmptySchemaCache()
  vi.spyOn(CompletionServiceModule, 'registerModelConnection')
  vi.spyOn(CompletionServiceModule, 'unregisterModelConnection')
  vi.spyOn(CompletionServiceModule, 'resetModelConnections')
}

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  resetWorkspaceStore()
  useAiStore.setState({ tabs: {} })
  useSettingsStore.setState({
    settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
  })
})

describe('QueryEditorTab', () => {
  it('renders the toolbar, the Monaco editor and the empty result panel for a fresh tab', async () => {
    render(<QueryEditorTab tab={mockTab} />)

    expect(screen.getByTestId('query-editor-tab')).toBeInTheDocument()
    expect(screen.getByTestId('editor-toolbar')).toBeInTheDocument()
    expect(await screen.findByTestId('monaco-editor-wrapper')).toBeInTheDocument()
    expect(screen.getByTestId('result-panel')).toBeInTheDocument()
    expect(screen.getByText('Run a query to see results')).toBeInTheDocument()
    expect(screen.queryByTestId('toolbar-execute')).not.toBeInTheDocument()
    expect(screen.getByTestId('toolbar-execute-all')).toBeDisabled()
  })

  it('does not render AI panel inside the query tab tree', () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
    })
    useAiStore.setState({
      tabs: { [TEST_TAB_ID]: emptyAiTabState({ isPanelOpen: true }) },
    })
    render(<QueryEditorTab tab={mockTab} />)
    expect(screen.queryByTestId('ai-panel')).not.toBeInTheDocument()
  })

  it('does not show AI toggle on the editor toolbar when ai.enabled is true', () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
    })
    render(<QueryEditorTab tab={mockTab} />)
    expect(screen.queryByTestId('toolbar-ai-toggle')).not.toBeInTheDocument()
  })
})

describe('diff overlay and AI panel', () => {
  function openAiTabState(overrides?: Parameters<typeof makeAiTabState>[0]) {
    return makeAiTabState({ isPanelOpen: true, connectionId: TEST_CONNECTION_ID, ...overrides })
  }

  function renderQueryTabWithAiWorkspace() {
    return render(
      <AiDiffBridgeProvider>
        <div style={{ height: WORKSPACE_VIEWPORT_HEIGHT_PX, minHeight: 0 }}>
          <WorkspaceBody
            tabs={[mockTab]}
            activeTabId={mockTab.id}
            connectionId={mockTab.connectionId}
            renderTabStack={() => <QueryEditorTab tab={mockTab} />}
          />
        </div>
      </AiDiffBridgeProvider>
    )
  }

  beforeEach(() => {
    silenceConsole('error')
    useQueryStore.setState({ tabs: {} })
    resetWorkspaceStore()
    useAiStore.setState({ tabs: {} })
    useToastStore.setState({ toasts: [] })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
    })
  })

  describe('QueryEditorTab — diff overlay', () => {
    it('editor area renders alongside AI panel and result panel', async () => {
      useAiStore.setState({
        tabs: { [TEST_TAB_ID]: openAiTabState() },
      })
      renderQueryTabWithAiWorkspace()
      expect(screen.getByTestId('query-editor-tab')).toBeInTheDocument()
      expect(await screen.findByTestId('monaco-editor-wrapper')).toBeInTheDocument()
      expect(screen.getByTestId('result-panel')).toBeInTheDocument()
      expect(await screen.findByTestId('ai-panel')).toBeInTheDocument()
    })
  })
})

describe('editor focus on mount', () => {
  const mockFocus = vi.fn()
  const mockEditorInstance = createMonacoEditorFake({ focus: mockFocus })
  const focusTab = queryTab('tab-focus-1', 'Query 1')

  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    useQueryStore.setState({ tabs: {} })
    resetWorkspaceStore()
    useAiStore.setState({ tabs: {} })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
    })
    installEditorSpies(mockEditorInstance, true)
  })

  describe('QueryEditorTab - editor focus on mount', () => {
    it('calls editor.focus() when the Monaco editor mounts in a new query tab', async () => {
      render(<QueryEditorTab tab={focusTab} />)

      await waitFor(() => {
        expect(mockFocus).toHaveBeenCalled()
      })
    })
  })
})

describe('AI sidebar open state (Monaco layout)', () => {
  const mockLayout = vi.fn()
  const mockEditorInstance = createMonacoEditorFake({ layout: mockLayout })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    useQueryStore.setState({ tabs: {} })
    resetWorkspaceStore()
    useAiStore.setState({ tabs: {} })
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
    })
    installEditorSpies(mockEditorInstance)
  })

  describe('QueryEditorTab — AI sidebar open state (Monaco layout)', () => {
    beforeEach(() => {
      useSettingsStore.setState({
        settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
      })
    })

    it('calls editor.layout() when isPanelOpen toggles in the AI store', async () => {
      useAiStore.setState({
        tabs: { [TEST_TAB_ID]: emptyAiTabState({ isPanelOpen: false }) },
      })
      render(<QueryEditorTab tab={mockTab} />)

      // Wait for the lazy-loaded MonacoEditorWrapper to mount and fire onMount
      await waitFor(() => {
        expect(screen.getByTestId('monaco-editor')).toBeInTheDocument()
      })
      mockLayout.mockClear()

      act(() => {
        useAiStore.setState({
          tabs: { [TEST_TAB_ID]: emptyAiTabState({ isPanelOpen: true }) },
        })
      })

      await waitFor(() => {
        expect(mockLayout).toHaveBeenCalled()
      })
    })
  })
})
