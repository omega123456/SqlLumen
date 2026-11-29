import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { WorkspaceArea } from '../../../../components/layout/WorkspaceArea'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { requireActiveTabId } from '../../../helpers/workspace-test-utils'
import { resetSettingsStore, settingsWith } from '../../../helpers/settings-test-utils'
import {
  designerTabInput,
  openTableDataTab,
  schemaInfoTabInput,
} from '../../../helpers/workspace-tab-fixtures'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  REORDERED_LAST_SLOT_INDEX,
  resetWorkspaceAreaStores,
  seedSingleConnection,
  waitForWorkspaceTableDataSettled,
  waitForWorkspaceTableDesignerSettled,
} from './test-helpers'

beforeEach(() => {
  resetWorkspaceAreaStores()
})

describe('WorkspaceArea panels and tabs', () => {
  it('renders nothing without an active connection', () => {
    const { container } = render(<WorkspaceArea />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows connected placeholder when connection is active and no tabs', () => {
    seedSingleConnection(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    expect(screen.getByText(/Connected to Test DB/)).toBeInTheDocument()
    expect(screen.getByText(/127\.0\.0\.1:3306/)).toBeInTheDocument()
  })

  it('renders TableDataTab when workspace has a table-data tab', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })

    render(<WorkspaceArea />)

    expect(screen.getByTestId('workspace-tabs')).toBeInTheDocument()
    expect(screen.getByText('users')).toBeInTheDocument()
    await waitForWorkspaceTableDataSettled()
    expect(screen.getByTestId('workspace-panel')).toHaveAttribute('data-active', 'true')
  })

  it('keeps multiple active-connection tabs mounted in workspace panels', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })
    const tableTabId = requireActiveTabId(TEST_CONNECTION_ID)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    await waitForWorkspaceTableDataSettled({ waitForLoad: false })
    await waitFor(() => {
      expect(screen.getByTestId('query-editor-tab')).toBeInTheDocument()
    })
    expect(
      screen.getAllByTestId('workspace-panel').map((panel) => panel.getAttribute('data-tab-id'))
    ).toEqual([tableTabId, queryTabId])
  })

  it('marks only the active workspace panel as active', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    openTableDataTab({ databaseName: 'mydb' })
    const tableTabId = requireActiveTabId(TEST_CONNECTION_ID)
    const queryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, queryTabId)

    render(<WorkspaceArea />)

    await waitFor(() =>
      expect(
        screen.getAllByTestId('workspace-panel').map((panel) => ({
          tabId: panel.getAttribute('data-tab-id'),
          active: panel.getAttribute('data-active'),
        }))
      ).toEqual([
        { tabId: tableTabId, active: 'false' },
        { tabId: queryTabId, active: 'true' },
      ])
    )
  })

  it('keeps mounted workspace panel DOM order stable when query tabs reorder', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    const firstQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
    const secondQueryTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    await waitFor(() =>
      expect(
        screen.getAllByTestId('workspace-panel').map((panel) => panel.getAttribute('data-tab-id'))
      ).toEqual([firstQueryTabId, secondQueryTabId])
    )

    act(() => {
      useWorkspaceStore
        .getState()
        .reorderWorkspaceTab(TEST_CONNECTION_ID, firstQueryTabId, REORDERED_LAST_SLOT_INDEX)
    })

    expect(
      useWorkspaceStore
        .getState()
        .tabsByConnection[TEST_CONNECTION_ID].filter((tab) => tab.type === 'query-editor')
        .map((tab) => tab.id)
    ).toEqual([secondQueryTabId, firstQueryTabId])

    const reorderedPanelOrder = screen
      .getAllByTestId('workspace-panel')
      .map((panel) => panel.getAttribute('data-tab-id'))
    expect(reorderedPanelOrder).toEqual([firstQueryTabId, secondQueryTabId])
  })

  it('emits deactivation before activation when active tab changes', async () => {
    const events: string[] = []
    const onDeactivated = (event: Event) => {
      if (event instanceof CustomEvent) {
        events.push(`deactivated:${event.detail.tabId}`)
      }
    }
    const onActivated = (event: Event) => {
      if (event instanceof CustomEvent) {
        events.push(`activated:${event.detail.tabId}`)
      }
    }
    document.addEventListener('workspace-tab-deactivated', onDeactivated)
    document.addEventListener('workspace-tab-activated', onActivated)

    try {
      seedSingleConnection(TEST_CONNECTION_ID)
      const firstTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
      const secondTabId = useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)
      useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, firstTabId)

      render(<WorkspaceArea />)
      await waitFor(() => expect(events).toEqual([`activated:${firstTabId}`]))

      act(() => {
        useWorkspaceStore.getState().setActiveTab(TEST_CONNECTION_ID, secondTabId)
      })
      await waitFor(() =>
        expect(events).toEqual([
          `activated:${firstTabId}`,
          `deactivated:${firstTabId}`,
          `activated:${secondTabId}`,
        ])
      )
    } finally {
      document.removeEventListener('workspace-tab-deactivated', onDeactivated)
      document.removeEventListener('workspace-tab-activated', onActivated)
    }
  })

  it('renders SchemaInfoTab for schema-info tab type', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(
      schemaInfoTabInput({
        label: 'users info',
        databaseName: 'mydb',
      })
    )

    render(<WorkspaceArea />)

    await waitFor(() => {
      expect(screen.getByTestId('schema-info-tab')).toBeInTheDocument()
    })
  })

  it('renders QueryEditorTab for query-editor tab type', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    expect(screen.getByTestId('query-editor-tab')).toBeInTheDocument()
    expect(screen.getByTestId('editor-toolbar')).toBeInTheDocument()
    expect(await screen.findByTestId('monaco-editor-wrapper')).toBeInTheDocument()
    expect(screen.getByTestId('result-panel')).toBeInTheDocument()
  })

  it('shows the workspace AI panel host when AI is enabled and a query tab is active', () => {
    resetSettingsStore(
      settingsWith({ 'ai.enabled': 'true', 'ai.embeddingModel': 'nomic-embed-text' })
    )
    seedSingleConnection(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openQueryTab(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    expect(screen.getByTestId('workspace-ai-panel-host')).toBeInTheDocument()
  })

  it('renders TableDesignerTab for table-designer tab type', async () => {
    seedSingleConnection(TEST_CONNECTION_ID)
    useWorkspaceStore.getState().openTab(designerTabInput({ databaseName: 'mydb' }))

    render(<WorkspaceArea />)

    await waitForWorkspaceTableDesignerSettled()
  })

  it('always shows workspace-tabs and "+" button when connected', () => {
    seedSingleConnection(TEST_CONNECTION_ID)

    render(<WorkspaceArea />)

    expect(screen.getByTestId('workspace-tabs')).toBeInTheDocument()
    expect(screen.getByTestId('new-query-tab-button')).toBeInTheDocument()
  })
})
