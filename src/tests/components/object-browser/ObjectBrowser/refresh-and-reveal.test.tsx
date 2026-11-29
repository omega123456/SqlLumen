import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ObjectBrowser } from '../../../../components/object-browser/ObjectBrowser'
import { useSchemaStore, makeNodeId } from '../../../../stores/schema-store'
import { requireDefined } from '../../../helpers/assertion-utils'
import { domRect, requireElement } from '../../../helpers/dom-test-utils'
import { ECOMMERCE_DB } from './ObjectBrowser.fixtures'
import {
  CONN_ID,
  setupConnectedState,
  setSchemaState,
  setupDatabaseNodes,
  setUpObjectBrowserTest,
} from './test-helpers'

beforeEach(() => {
  setUpObjectBrowserTest()
})

describe('ObjectBrowser', () => {
  // ---------------------------------------------------------------------------
  // Bug: F5 should refresh the selected/active database
  // ---------------------------------------------------------------------------

  it('pressing F5 on the tree calls refreshDatabase for the selected database', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
    const refreshDatabase = vi.fn().mockResolvedValue(undefined)
    setSchemaState({
      refreshDatabase: refreshDatabase,
      connectionStates: {
        [CONN_ID]: {
          ...useSchemaStore.getState().connectionStates[CONN_ID],
          selectedNodeId: databaseId,
          expandedNodes: new Set([databaseId]),
        },
      },
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )

    // Focus a tree item and press F5
    const dbNode = requireDefined(
      screen.getByText(ECOMMERCE_DB).closest('[role="treeitem"]'),
      'database treeitem'
    )
    await user.click(dbNode)
    await user.keyboard('{F5}')

    await waitFor(() => {
      expect(refreshDatabase).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB)
    })
  })

  it('F5 should call refreshDatabase for selected database', async () => {
    setupConnectedState()
    setupDatabaseNodes()

    const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)

    // Select a database node and set up mock before render
    const refreshMock = vi.fn().mockResolvedValue(undefined)
    const origRefresh = useSchemaStore.getState().refreshDatabase

    act(() => {
      const state = useSchemaStore.getState()
      useSchemaStore.setState({
        refreshDatabase: refreshMock,
        connectionStates: {
          ...state.connectionStates,
          [CONN_ID]: {
            ...state.connectionStates[CONN_ID],
            selectedNodeId: databaseId,
          },
        },
      })
    })

    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={vi.fn()} />
    )

    // Fire F5 keydown on the tree container
    const treeContainer = screen.getByTestId('object-browser-scroll')
    fireEvent.keyDown(treeContainer, { key: 'F5' })

    expect(refreshMock).toHaveBeenCalledWith(CONN_ID, ECOMMERCE_DB)
    setSchemaState({ refreshDatabase: origRefresh })
  })
})

describe('ObjectBrowser pinned database row and reveal requests', () => {
  const databaseId = makeNodeId('database', ECOMMERCE_DB, ECOMMERCE_DB)
  const tablesCategoryId = makeNodeId('category', ECOMMERCE_DB, 'table')
  const tableId = makeNodeId('table', ECOMMERCE_DB, 'users')

  function expandEcommerce() {
    act(() => {
      useSchemaStore.setState((state) => ({
        connectionStates: {
          ...state.connectionStates,
          [CONN_ID]: {
            ...state.connectionStates[CONN_ID],
            expandedNodes: new Set([databaseId, tablesCategoryId]),
          },
        },
      }))
    })
  }

  function renderBrowser() {
    render(
      <ObjectBrowser connectionId={CONN_ID} favouritesOpen={false} onToggleFavourites={() => {}} />
    )
  }

  it('scrolls to and focuses the requested node', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    const scrollSpy = vi.spyOn(Element.prototype, 'scrollIntoView')
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveFocus())
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' })
    scrollSpy.mockRestore()
  })

  it('hides the focus ring on the revealed row until a key is pressed', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveFocus())
    expect(row).toHaveAttribute('data-suppress-focus-ring', 'true')

    fireEvent.keyDown(row, { key: 'Shift' })
    expect(row).not.toHaveAttribute('data-suppress-focus-ring')
  })

  it('restores the focus ring when the revealed row loses focus', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    const row = screen.getByTestId(`tree-node-${tableId}`)
    await waitFor(() => expect(row).toHaveAttribute('data-suppress-focus-ring', 'true'))

    act(() => {
      row.blur()
    })
    expect(row).not.toHaveAttribute('data-suppress-focus-ring')
  })

  it('does not replay a reveal request made before it mounted', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })
    renderBrowser()

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).not.toHaveFocus())
  })

  it('ignores reveal requests for another connection', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    act(() => {
      useSchemaStore.getState().requestReveal('other-conn', tableId)
    })

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).not.toHaveFocus())
  })

  it('clears the filter when it hides the requested node', async () => {
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    act(() => {
      useSchemaStore.getState().setFilter('analytics', CONN_ID)
    })
    renderBrowser()
    expect(screen.queryByTestId(`tree-node-${tableId}`)).not.toBeInTheDocument()

    act(() => {
      useSchemaStore.getState().requestReveal(CONN_ID, tableId)
    })

    await waitFor(() => expect(screen.getByTestId(`tree-node-${tableId}`)).toHaveFocus())
    expect(useSchemaStore.getState().connectionStates[CONN_ID].filterText).toBe('')
  })

  it('pins the scrolled-past database and scrolls back to it on click', async () => {
    const user = userEvent.setup()
    setupConnectedState()
    setupDatabaseNodes()
    expandEcommerce()
    renderBrowser()

    const scroller = screen.getByTestId('object-browser-scroll')
    const section = requireElement(
      screen.getByTestId(`tree-node-sticky-${databaseId}`).parentElement,
      HTMLElement,
      'sticky section'
    )
    scroller.getBoundingClientRect = () => domRect({ top: 100, bottom: 400, height: 300 })
    section.getBoundingClientRect = () => domRect({ top: 40, bottom: 300, height: 260 })
    const scrollTo = vi.fn()
    scroller.scrollTo = scrollTo
    scroller.scrollTop = 200

    act(() => {
      scroller.dispatchEvent(new Event('scroll'))
    })

    const sticky = screen.getByTestId(`tree-node-sticky-${databaseId}`)
    await waitFor(() => expect(sticky).toHaveAttribute('data-pinned', 'true'))

    await user.click(screen.getByTestId(`tree-node-${databaseId}`))

    expect(scrollTo).toHaveBeenCalledWith({ top: 140, behavior: 'smooth' })
    // Clicking the pinned row must not collapse the database
    expect(useSchemaStore.getState().connectionStates[CONN_ID].expandedNodes.has(databaseId)).toBe(
      true
    )
  })
})
