import { beforeEach, describe, expect, it } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { McpServerSnapshot, SelectMcpToolsRequest } from '../../../../lib/ai-commands'
import { createDeferred } from '../../../helpers/assertion-utils'
import { ipc, onPayload } from '../../../ipc-mock'
import {
  ALL_TOOLS_OFF,
  ALL_TOOLS_ON,
  BEARER_SERVER,
  BULK_TOOL_REQUESTS,
  CONNECTED_OAUTH_SERVER,
  DISABLED_SERVER_WITH_TOOLS,
  EDITED_SERVER,
  FAILED_SIGN_IN_SERVER,
  MCP_REQUESTS,
  MCP_TEXT,
  NEW_SERVER_DESTINATION,
  OAUTH_SERVER,
  PREREGISTERED_OAUTH_DESTINATION,
  REGISTRATION_FAILED,
  SIGNED_IN_BEARER,
  SINGLE_TOOL_SERVER,
} from './assistant.fixtures'
import { renderAiSettings, setupAiSettingsBeforeEach } from './test-helpers'

const TOOLS_PAGE = 'ai-tools'

beforeEach(() => {
  setupAiSettingsBeforeEach()
  ipc.override('assistant_mcp_servers', () => [OAUTH_SERVER])
})

async function openServer() {
  const user = userEvent.setup()
  await renderAiSettings(TOOLS_PAGE)
  await user.click(await screen.findByRole('button', { name: MCP_TEXT.server }))
  return user
}

async function startAdding(destination: typeof NEW_SERVER_DESTINATION) {
  const user = userEvent.setup()
  ipc.override('assistant_mcp_servers', () => [])
  await renderAiSettings(TOOLS_PAGE)
  await screen.findByText(MCP_TEXT.empty)
  await user.click(screen.getByRole('button', { name: MCP_TEXT.add }))
  const dialog = within(await screen.findByRole('dialog', { name: MCP_TEXT.addDialog }))
  expect(dialog.getByRole('button', { name: MCP_TEXT.add })).toBeDisabled()
  await user.type(dialog.getByLabelText(MCP_TEXT.name), destination.name)
  await user.type(dialog.getByLabelText(MCP_TEXT.endpoint), destination.endpoint)
  return { user, dialog }
}

describe('AiSettings — McpServers', () => {
  it('requires trust from the collapsed header, then reflects tool selection and refresh', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_enable_mcp_server', () => [CONNECTED_OAUTH_SERVER])
    ipc.override('assistant_select_mcp_tools', () => [ALL_TOOLS_OFF])
    ipc.override('assistant_refresh_mcp_server', () => [CONNECTED_OAUTH_SERVER])
    await renderAiSettings(TOOLS_PAGE)
    await user.click(await screen.findByRole('switch', { name: MCP_TEXT.enable }))
    expect(screen.getByText(MCP_TEXT.trust)).toBeInTheDocument()
    expect(ipc.payloads('assistant_enable_mcp_server')).toEqual([])
    await user.click(screen.getByRole('button', { name: MCP_TEXT.confirm }))
    expect(await screen.findByText(MCP_TEXT.connected)).toBeInTheDocument()
    expect(ipc.payloads('assistant_enable_mcp_server')).toEqual(MCP_REQUESTS.enable)
    expect(screen.queryByRole('switch', { name: MCP_TEXT.allowSearch })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.server }))
    await user.click(screen.getByRole('switch', { name: MCP_TEXT.allowSearch }))
    expect(await screen.findByText(MCP_TEXT.toolsOff)).toBeInTheDocument()
    expect(ipc.payloads('assistant_select_mcp_tools')).toEqual(MCP_REQUESTS.select)
    await user.click(screen.getByRole('button', { name: MCP_TEXT.refresh }))
    expect(await screen.findByText(MCP_TEXT.connected)).toBeInTheDocument()
    expect(ipc.calls('assistant_refresh_mcp_server')).toEqual(MCP_REQUESTS.oauth)
  })

  it('allows and blocks all listed tools with one request each and ignores clicks while saving', async () => {
    const allowing = createDeferred<McpServerSnapshot[]>()
    ipc.override('assistant_mcp_servers', () => [CONNECTED_OAUTH_SERVER])
    ipc.override(
      'assistant_select_mcp_tools',
      onPayload<SelectMcpToolsRequest>((request) =>
        request.enabled ? allowing.promise : [ALL_TOOLS_OFF]
      )
    )
    const user = await openServer()
    const allowAll = screen.getByRole('button', { name: MCP_TEXT.allowAll })
    const blockAll = screen.getByRole('button', { name: MCP_TEXT.blockAll })
    const searchSwitch = screen.getByRole('switch', { name: MCP_TEXT.allowSearch })
    const noteSwitch = screen.getByRole('switch', { name: MCP_TEXT.allowNote })
    expect(screen.getByText(MCP_TEXT.mixedTools)).toBeInTheDocument()

    await user.click(allowAll)
    expect(allowAll).toHaveFocus()
    expect(allowAll).toBeEnabled()
    await user.click(allowAll)
    await user.click(blockAll)
    await user.click(searchSwitch)
    expect(ipc.payloads('assistant_select_mcp_tools')).toEqual([BULK_TOOL_REQUESTS[0]])
    expect(noteSwitch).not.toBeChecked()

    await act(async () => allowing.resolve([ALL_TOOLS_ON]))
    expect(screen.getByText(MCP_TEXT.allToolsAllowed)).toBeInTheDocument()
    expect(searchSwitch).toBeChecked()
    expect(noteSwitch).toBeChecked()
    await user.click(blockAll)
    expect(await screen.findByText(MCP_TEXT.noToolsAllowed)).toBeInTheDocument()
    expect(searchSwitch).not.toBeChecked()
    expect(noteSwitch).not.toBeChecked()
    expect(ipc.payloads('assistant_select_mcp_tools')).toEqual(BULK_TOOL_REQUESTS)
  })

  it('shows only the individual switch when the server lists one tool', async () => {
    ipc.override('assistant_mcp_servers', () => [SINGLE_TOOL_SERVER])
    await openServer()
    expect(screen.getByText(MCP_TEXT.oneTool)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: MCP_TEXT.allowSearch })).toBeChecked()
    expect(screen.queryByTestId('mcp-tools-bulk')).not.toBeInTheDocument()
  })

  it('keeps bulk buttons and individual switches disabled while a server is off', async () => {
    ipc.override('assistant_mcp_servers', () => [DISABLED_SERVER_WITH_TOOLS])
    await openServer()
    expect(screen.getByRole('button', { name: MCP_TEXT.allowAll })).toBeDisabled()
    expect(screen.getByRole('button', { name: MCP_TEXT.blockAll })).toBeDisabled()
    expect(screen.getByRole('switch', { name: MCP_TEXT.allowSearch })).toBeDisabled()
  })

  it('shows the selection error and keeps the saved switches when the batch fails', async () => {
    ipc.override('assistant_mcp_servers', () => [CONNECTED_OAUTH_SERVER])
    ipc.override('assistant_select_mcp_tools', () => {
      throw new Error(MCP_TEXT.storageFailure)
    })
    const user = await openServer()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.blockAll }))
    const card = screen.getByTestId('mcp-server-card')
    expect(await within(card).findByTestId('mcp-tool-selection-error')).toHaveTextContent(
      MCP_TEXT.storageFailure
    )
    expect(screen.getByText(MCP_TEXT.mixedTools)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: MCP_TEXT.allowSearch })).toBeChecked()
    expect(screen.getByRole('switch', { name: MCP_TEXT.allowNote })).not.toBeChecked()
  })

  it('leaves the server disconnected and offers fresh sign-in when browser sign-in fails', async () => {
    ipc.override('assistant_sign_in_mcp_server', () => {
      throw new Error(MCP_TEXT.denied)
    })
    ipc.override('assistant_mcp_servers', () => [FAILED_SIGN_IN_SERVER])
    const user = await openServer()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.signIn }))
    expect(await screen.findByTestId('mcp-error')).toHaveTextContent(MCP_TEXT.denied)
    expect(screen.getByRole('button', { name: MCP_TEXT.signIn })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent(MCP_TEXT.deniedHint)
    await user.click(screen.getByRole('button', { name: MCP_TEXT.dismiss }))
    expect(screen.queryByTestId('mcp-error')).not.toBeInTheDocument()
  })

  it('opens a newly added bearer server, saves its secret separately, signs out and removes it', async () => {
    ipc.override('assistant_configure_mcp_server', () => [BEARER_SERVER])
    ipc.override('assistant_authenticate_mcp_server', () => [SIGNED_IN_BEARER])
    ipc.override('assistant_sign_out_mcp_server', () => [BEARER_SERVER])
    ipc.override('assistant_remove_mcp_server', () => [])
    const { user, dialog } = await startAdding(NEW_SERVER_DESTINATION)
    await user.click(dialog.getByLabelText(MCP_TEXT.authentication))
    await user.click(screen.getByRole('option', { name: MCP_TEXT.bearer }))
    expect(dialog.queryByRole('button', { name: MCP_TEXT.options })).not.toBeInTheDocument()
    await user.click(dialog.getByRole('button', { name: MCP_TEXT.add }))
    const secretInput = await screen.findByTestId('mcp-secret-input')
    expect(ipc.payloads('assistant_configure_mcp_server')).toEqual(MCP_REQUESTS.addBearer)
    expect(secretInput).toHaveAttribute('type', 'password')
    await user.type(secretInput, MCP_TEXT.secret)
    await user.click(screen.getByRole('button', { name: MCP_TEXT.saveSecret }))
    const signOut = await screen.findByRole('button', { name: MCP_TEXT.signOut })
    expect(ipc.payloads('assistant_authenticate_mcp_server')).toEqual(MCP_REQUESTS.authenticate)
    await user.click(signOut)
    expect(await screen.findByTestId('mcp-secret-input')).toHaveValue('')
    expect(ipc.calls('assistant_sign_out_mcp_server')).toEqual(MCP_REQUESTS.bearer)
    await user.click(screen.getByRole('button', { name: MCP_TEXT.remove }))
    expect(ipc.calls('assistant_remove_mcp_server')).toEqual(MCP_REQUESTS.bearer)
    expect(screen.queryByTestId('mcp-server-card')).not.toBeInTheDocument()
  })

  it('discloses optional OAuth fields and leaves a blank authorization server to discovery', async () => {
    ipc.override('assistant_configure_mcp_server', () => [OAUTH_SERVER])
    const { user, dialog } = await startAdding(PREREGISTERED_OAUTH_DESTINATION)
    const options = dialog.getByRole('button', { name: MCP_TEXT.options })
    expect(options).toHaveTextContent(MCP_TEXT.automatic)
    expect(dialog.queryByLabelText(MCP_TEXT.client)).not.toBeInTheDocument()
    await user.click(options)
    const { clientId } = PREREGISTERED_OAUTH_DESTINATION.authentication
    await user.type(dialog.getByLabelText(MCP_TEXT.client), ` ${clientId} `)
    await user.type(dialog.getByLabelText(MCP_TEXT.issuer), MCP_TEXT.blank)
    await user.click(options)
    expect(options).toHaveTextContent(MCP_TEXT.custom)
    await user.click(dialog.getByRole('button', { name: MCP_TEXT.add }))
    expect(await screen.findByRole('button', { name: MCP_TEXT.signIn })).toBeEnabled()
    expect(ipc.payloads('assistant_configure_mcp_server')).toEqual(MCP_REQUESTS.addOAuth)
  })

  it('offers Add client ID after a rejected registration and edits the existing server in place', async () => {
    ipc.override('assistant_sign_in_mcp_server', () => {
      throw new Error(MCP_TEXT.registrationError)
    })
    ipc.override('assistant_configure_mcp_server', () => [EDITED_SERVER])
    const user = await openServer()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.signIn }))
    expect(await screen.findByText(MCP_TEXT.warning)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: MCP_TEXT.signIn })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.addClient }))
    const dialog = within(await screen.findByRole('dialog', { name: MCP_TEXT.editDialog }))
    expect(dialog.getByLabelText(MCP_TEXT.name)).toHaveValue(OAUTH_SERVER.destination.name)
    expect(dialog.getByLabelText(MCP_TEXT.endpoint)).toHaveValue(OAUTH_SERVER.destination.endpoint)
    expect(dialog.getByText(MCP_TEXT.editNote)).toBeInTheDocument()
    const { clientId, issuer } = EDITED_SERVER.destination.authentication
    await user.type(dialog.getByLabelText(MCP_TEXT.client), clientId)
    await user.type(dialog.getByLabelText(MCP_TEXT.issuer), issuer)
    await user.click(dialog.getByRole('button', { name: MCP_TEXT.save }))
    expect(ipc.payloads('assistant_configure_mcp_server')).toEqual(MCP_REQUESTS.edit)
    expect(screen.queryByText(MCP_TEXT.warning)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.edit }))
    expect(screen.getByLabelText(MCP_TEXT.client)).toHaveValue(clientId)
    expect(screen.getByLabelText(MCP_TEXT.issuer)).toHaveValue(issuer)
  })

  it('shows registration failures in a collapsed snapshot and keeps failed edits open', async () => {
    const user = userEvent.setup()
    ipc.override('assistant_mcp_servers', () => [REGISTRATION_FAILED])
    ipc.override('assistant_configure_mcp_server', () => {
      throw new Error(MCP_TEXT.invalid)
    })
    await renderAiSettings(TOOLS_PAGE)
    expect(await screen.findByText(MCP_TEXT.needsClient)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: MCP_TEXT.server }))
    await user.click(screen.getByRole('button', { name: MCP_TEXT.addClient }))
    const dialog = within(await screen.findByRole('dialog', { name: MCP_TEXT.editDialog }))
    const { clientId } = EDITED_SERVER.destination.authentication
    await user.type(dialog.getByLabelText(MCP_TEXT.client), clientId)
    await user.click(dialog.getByRole('button', { name: MCP_TEXT.save }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(MCP_TEXT.invalid)
    expect(dialog.getByLabelText(MCP_TEXT.client)).toHaveValue(clientId)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: MCP_TEXT.editDialog })).not.toBeInTheDocument()
  })
})
