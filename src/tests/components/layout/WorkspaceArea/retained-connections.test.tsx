import { describe, it, expect, beforeEach } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { WorkspaceArea } from '../../../../components/layout/WorkspaceArea'
import { useConnectionStore } from '../../../../stores/connection-store'
import { useWorkspaceStore } from '../../../../stores/workspace-store'
import { makeActiveConnectionFor, resetWorkspaceAreaStores } from './test-helpers'

beforeEach(() => {
  resetWorkspaceAreaStores()
})

describe('WorkspaceArea retained connection workspaces', () => {
  it('keeps every open connection workspace mounted when switching connections', async () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-a': makeActiveConnectionFor('session-a'),
        'session-b': makeActiveConnectionFor('session-b'),
      },
      activeTabId: 'session-a',
    })
    act(() => {
      useWorkspaceStore.getState().setVisibleConnectionSession('session-a')
    })

    useWorkspaceStore.getState().openQueryTab('session-a', 'Query A')
    useWorkspaceStore.getState().openQueryTab('session-b', 'Query B')

    render(<WorkspaceArea />)

    expect(screen.getByTestId('active-connection-workspace')).toHaveAttribute(
      'data-session-id',
      'session-a'
    )
    expect(screen.getByTestId('inactive-connection-workspace')).toHaveAttribute(
      'data-session-id',
      'session-b'
    )

    act(() => {
      useConnectionStore.setState({ activeTabId: 'session-b' })
      useWorkspaceStore.getState().setVisibleConnectionSession('session-b')
    })

    await waitFor(() => {
      expect(screen.getByTestId('active-connection-workspace')).toHaveAttribute(
        'data-session-id',
        'session-b'
      )
    })
    const inactiveRoot = screen.getByTestId('inactive-connection-workspace')
    expect(inactiveRoot).toHaveAttribute('data-session-id', 'session-a')
    expect(inactiveRoot).toHaveAttribute('aria-hidden', 'true')
    expect(inactiveRoot).toHaveAttribute('inert')
  })

  it('marks only the visible connection subtree active via scoped selectors', () => {
    useConnectionStore.setState({
      activeConnections: {
        'session-a': makeActiveConnectionFor('session-a'),
        'session-b': makeActiveConnectionFor('session-b'),
      },
      activeTabId: 'session-b',
    })
    act(() => {
      useWorkspaceStore.getState().setVisibleConnectionSession('session-b')
    })

    useWorkspaceStore.getState().openQueryTab('session-a', 'Query A')
    useWorkspaceStore.getState().openQueryTab('session-b', 'Query B')

    render(<WorkspaceArea />)

    const activeRoot = screen.getByTestId('active-connection-workspace')
    expect(within(activeRoot).getByText('Query B')).toBeInTheDocument()
    expect(within(activeRoot).queryByText('Query A')).not.toBeInTheDocument()
  })

  it('emits deactivation before activation with correct connection context on switch', async () => {
    const events: string[] = []
    const onDeactivated = (event: Event) => {
      if (event instanceof CustomEvent) {
        events.push(`deactivated:${event.detail.connectionId}:${event.detail.tabId}`)
      }
    }
    const onActivated = (event: Event) => {
      if (event instanceof CustomEvent) {
        events.push(`activated:${event.detail.connectionId}:${event.detail.tabId}`)
      }
    }
    document.addEventListener('workspace-tab-deactivated', onDeactivated)
    document.addEventListener('workspace-tab-activated', onActivated)

    try {
      useConnectionStore.setState({
        activeConnections: {
          'session-a': makeActiveConnectionFor('session-a'),
          'session-b': makeActiveConnectionFor('session-b'),
        },
        activeTabId: 'session-a',
      })
      act(() => {
        useWorkspaceStore.getState().setVisibleConnectionSession('session-a')
      })

      const tabA = useWorkspaceStore.getState().openQueryTab('session-a', 'Query A')
      const tabB = useWorkspaceStore.getState().openQueryTab('session-b', 'Query B')

      render(<WorkspaceArea />)
      await waitFor(() => expect(events).toEqual([`activated:session-a:${tabA}`]))

      act(() => {
        useConnectionStore.setState({ activeTabId: 'session-b' })
        useWorkspaceStore.getState().setVisibleConnectionSession('session-b')
      })

      await waitFor(() =>
        expect(events).toEqual([
          `activated:session-a:${tabA}`,
          `deactivated:session-a:${tabA}`,
          `activated:session-b:${tabB}`,
        ])
      )
    } finally {
      document.removeEventListener('workspace-tab-deactivated', onDeactivated)
      document.removeEventListener('workspace-tab-activated', onActivated)
    }
  })
})
