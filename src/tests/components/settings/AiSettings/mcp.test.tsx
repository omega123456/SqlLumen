import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { McpServers } from '../../../../components/settings/ai-settings/McpServers'
import { ipc } from '../../../ipc-mock'
import { silenceConsole } from '../../../helpers/console-test-utils'
import {
  BEARER_SERVER,
  CONNECTED_OAUTH_SERVER,
  FAILED_SIGN_IN_SERVER,
  NEW_SERVER_DESTINATION,
  OAUTH_SERVER,
  PREREGISTERED_OAUTH_DESTINATION,
} from './assistant.fixtures'

beforeEach(() => {
  silenceConsole()
  ipc.override('assistant_mcp_servers', () => [OAUTH_SERVER])
})

describe('AiSettings — McpServers', () => {
  it('requires disclosure confirmation before enabling a server, toggles individual tools and refreshes', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_enable_mcp_server', () => [CONNECTED_OAUTH_SERVER])
    ipc.override('assistant_select_mcp_tool', () => [
      {
        ...CONNECTED_OAUTH_SERVER,
        tools: [
          { ...CONNECTED_OAUTH_SERVER.tools[0], enabled: false },
          CONNECTED_OAUTH_SERVER.tools[1],
        ],
      },
    ])
    ipc.override('assistant_refresh_mcp_server', () => [CONNECTED_OAUTH_SERVER])

    render(<McpServers aiEnabled={true} />)

    await waitFor(() => {
      expect(screen.getByTestId('mcp-server-card')).toBeInTheDocument()
    })
    expect(screen.getByTestId('mcp-tools-empty')).toHaveTextContent(
      'Sign in and enable the server to list its tools.'
    )

    await user.click(screen.getByRole('switch', { name: 'Enable Operations handbook' }))
    expect(screen.getByText('Trust Operations handbook?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enable server' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_enable_mcp_server')).toEqual([
        { serverId: OAUTH_SERVER.id, enabled: true },
      ])
      expect(screen.getByRole('switch', { name: 'Allow search_documents' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('switch', { name: 'Allow search_documents' }))
    await waitFor(() => {
      expect(ipc.payloads('assistant_select_mcp_tool')).toEqual([
        { serverId: OAUTH_SERVER.id, name: 'search_documents', enabled: false },
      ])
    })

    await user.click(screen.getByRole('button', { name: 'Refresh tools' }))
    await waitFor(() => {
      expect(ipc.calls('assistant_refresh_mcp_server')).toEqual([{ serverId: OAUTH_SERVER.id }])
    })
  })

  it('leaves the server disconnected and offers fresh sign-in when browser sign-in fails', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_sign_in_mcp_server', () => {
      throw new Error('The MCP authorization request was denied.')
    })
    ipc.override('assistant_mcp_servers', () => [FAILED_SIGN_IN_SERVER])

    render(<McpServers aiEnabled={true} />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with browser' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Sign in with browser' }))

    await waitFor(() => {
      expect(screen.getByTestId('mcp-error')).toHaveTextContent(
        'The MCP authorization request was denied.'
      )
    })
    expect(screen.getByRole('button', { name: 'Sign in with browser' })).toBeInTheDocument()
    expect(screen.getByText('Sign-in was denied. Try signing in again.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('mcp-error')).not.toBeInTheDocument()
  })

  it('adds a bearer server, saves a secret without echoing it, signs out and removes the server', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_mcp_servers', () => [])
    ipc.override('assistant_configure_mcp_server', () => [BEARER_SERVER])
    ipc.override('assistant_authenticate_mcp_server', () => [
      { ...BEARER_SERVER, hasCredential: true },
    ])
    ipc.override('assistant_sign_out_mcp_server', () => [BEARER_SERVER])
    ipc.override('assistant_remove_mcp_server', () => [])

    render(<McpServers aiEnabled={true} />)

    await user.type(screen.getByLabelText('Server name'), NEW_SERVER_DESTINATION.name)
    await user.type(screen.getByLabelText('HTTPS endpoint'), NEW_SERVER_DESTINATION.endpoint)
    await user.click(screen.getByLabelText('Authentication'))
    await user.click(screen.getByRole('option', { name: 'Bearer token' }))
    expect(screen.queryByLabelText('Client ID (optional)')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('mcp-add-server-button'))

    await waitFor(() => {
      expect(ipc.payloads('assistant_configure_mcp_server')).toEqual([
        { serverId: null, destination: NEW_SERVER_DESTINATION },
      ])
      expect(screen.getByTestId('mcp-secret-input')).toBeInTheDocument()
    })

    const secretInput = screen.getByTestId<HTMLInputElement>('mcp-secret-input')
    await user.type(secretInput, 'secret-token-value')
    await user.click(screen.getByRole('button', { name: 'Save bearer token' }))

    await waitFor(() => {
      expect(ipc.payloads('assistant_authenticate_mcp_server')).toEqual([
        { serverId: BEARER_SERVER.id, secret: 'secret-token-value' },
      ])
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => {
      expect(ipc.calls('assistant_sign_out_mcp_server')).toEqual([{ serverId: BEARER_SERVER.id }])
    })

    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => {
      expect(ipc.calls('assistant_remove_mcp_server')).toEqual([{ serverId: BEARER_SERVER.id }])
      expect(screen.queryByTestId('mcp-server-card')).not.toBeInTheDocument()
    })
  })

  it('adds an OAuth server with a pre-registered client ID and leaves a blank authorization server to discovery', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_mcp_servers', () => [])
    ipc.override('assistant_configure_mcp_server', () => [OAUTH_SERVER])

    render(<McpServers aiEnabled={true} />)

    const { authentication } = PREREGISTERED_OAUTH_DESTINATION
    await user.type(screen.getByLabelText('Server name'), PREREGISTERED_OAUTH_DESTINATION.name)
    await user.type(
      screen.getByLabelText('HTTPS endpoint'),
      PREREGISTERED_OAUTH_DESTINATION.endpoint
    )
    await user.type(screen.getByLabelText('Client ID (optional)'), ` ${authentication.clientId} `)
    await user.type(screen.getByLabelText('Authorization server (optional)'), '   ')
    await user.click(screen.getByTestId('mcp-add-server-button'))

    await waitFor(() => {
      expect(ipc.payloads('assistant_configure_mcp_server')).toEqual([
        { serverId: null, destination: PREREGISTERED_OAUTH_DESTINATION },
      ])
    })
  })
})
