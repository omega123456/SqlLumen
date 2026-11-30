import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor } from '@testing-library/react'
import { AppLayout } from '../../../../components/layout/AppLayout'
import { useShortcutStore } from '../../../../stores/shortcut-store'
import { seedActiveWorkspaceTab } from '../../../helpers/workspace-test-utils'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { useCommandPaletteRecentsStore } from '../../../../stores/command-palette-recents-store'
import { makeNodeId, useSchemaStore } from '../../../../stores/schema-store'
import { markSessionRestoreSettled } from '../../../helpers/connection-test-utils'
import { connectionStateWith } from '../../../helpers/schema-tree-fixtures'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../../helpers/test-constants'
import { objectEditorTab } from '../../../helpers/workspace-tab-fixtures'
import { setUpAppLayoutTest, setActiveQueryEditorTab } from './test-helpers'

beforeEach(() => {
  setUpAppLayoutTest()
})

describe('AppLayout', () => {
  it('shows the status bar, the tab strip and the connections page once restore settles', async () => {
    markSessionRestoreSettled()
    render(<AppLayout />)
    expect(screen.getByText('Ready')).toBeInTheDocument()
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument()
    expect(screen.getByLabelText('Show connections')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Connections' })).toBeInTheDocument()
  })

  describe('shortcut action registrations', () => {
    it('registers command-palette alongside the existing shortcut actions on mount', () => {
      render(<AppLayout />)
      const actions = useShortcutStore.getState()._actions
      expect(actions['execute-query']).toBeTypeOf('function')
      expect(actions['execute-all']).toBeTypeOf('function')
      expect(actions['execute-all-copy-path']).toBeTypeOf('function')
      expect(actions['format-query']).toBeTypeOf('function')
      expect(actions['command-palette']).toBeTypeOf('function')
      expect(actions['command-palette-table']).toBeTypeOf('function')
      expect(actions['save-file']).toBeTypeOf('function')
      expect(actions['new-query-tab']).toBeTypeOf('function')
      expect(actions['close-tab']).toBeTypeOf('function')
      expect(actions['settings']).toBeTypeOf('function')
      expect(actions['reveal-in-object-browser']).toBeTypeOf('function')
    })

    it('unregisters all actions on unmount', () => {
      const { unmount } = render(<AppLayout />)
      unmount()
      const actions = useShortcutStore.getState()._actions
      expect(actions['execute-query']).toBeUndefined()
      expect(actions['execute-all']).toBeUndefined()
      expect(actions['format-query']).toBeUndefined()
      expect(actions['command-palette']).toBeUndefined()
      expect(actions['command-palette-table']).toBeUndefined()
      expect(actions['save-file']).toBeUndefined()
      expect(actions['new-query-tab']).toBeUndefined()
      expect(actions['close-tab']).toBeUndefined()
      expect(actions['settings']).toBeUndefined()
      expect(actions['reveal-in-object-browser']).toBeUndefined()
    })

    it('initializes command palette recents on mount', async () => {
      const initializeFromBackend = vi.fn(() => Promise.resolve())
      useCommandPaletteRecentsStore.setState({ initializeFromBackend })

      render(<AppLayout />)

      await waitFor(() => {
        expect(initializeFromBackend).toHaveBeenCalledExactlyOnceWith()
      })
    })
  })

  describe('reveal-in-object-browser action', () => {
    function seedTree() {
      const dbId = makeNodeId('database', 'mydb', 'mydb')
      const categoryId = makeNodeId('category', 'mydb', 'view')
      const viewId = makeNodeId('view', 'mydb', 'v_orders')
      useSchemaStore.setState({
        revealRequest: null,
        connectionStates: {
          [TEST_CONNECTION_ID]: connectionStateWith({
            nodes: {
              [dbId]: {
                id: dbId,
                label: 'mydb',
                type: 'database',
                parentId: null,
                hasChildren: true,
                isLoaded: true,
              },
              [categoryId]: {
                id: categoryId,
                label: 'Views',
                type: 'category',
                parentId: dbId,
                hasChildren: true,
                isLoaded: true,
              },
              [viewId]: {
                id: viewId,
                label: 'v_orders',
                type: 'view',
                parentId: categoryId,
                hasChildren: false,
                isLoaded: true,
              },
            },
            childIdsByParentId: { __root__: [dbId], [dbId]: [categoryId], [categoryId]: [viewId] },
          }),
        },
      })
      return viewId
    }

    it("reveals the active tab's object", async () => {
      const viewId = seedTree()
      seedActiveWorkspaceTab(
        objectEditorTab(TEST_TAB_ID, {
          label: 'v_orders',
          databaseName: 'mydb',
          objectName: 'v_orders',
        })
      )
      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('reveal-in-object-browser')
      })

      await waitFor(() => expect(useSchemaStore.getState().revealRequest?.nodeId).toBe(viewId))
    })

    it('does nothing on a query editor tab', async () => {
      seedTree()
      setActiveQueryEditorTab()
      render(<AppLayout />)

      act(() => {
        useShortcutStore.getState().dispatchAction('reveal-in-object-browser')
      })

      await waitFor(() => expect(useSchemaStore.getState().revealRequest).toBeNull())
    })
  })

  it('mounts the command palette shell and toggles it via the registered action', async () => {
    render(<AppLayout />)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette')
    })
    expect(await screen.findByTestId('command-palette')).toBeInTheDocument()

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('command-palette')).not.toBeInTheDocument()
    })
  })

  it('opens the command palette in table scope via the table action', async () => {
    render(<AppLayout />)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette-table')
    })
    expect(await screen.findByTestId('command-palette')).toBeInTheDocument()
    expect(useCommandPaletteStore.getState().scopeToTable).toBe(true)

    act(() => {
      useShortcutStore.getState().dispatchAction('command-palette-table')
    })
    await waitFor(() => {
      expect(screen.queryByTestId('command-palette')).not.toBeInTheDocument()
    })
  })
})
