import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  ASSISTANT_EVENT_NAME,
  authenticateMcpServer,
  configureMcpServer,
  createChat,
  decideApproval,
  deleteChat,
  enableMcpServer,
  fetchAccessDefaults,
  fetchActivity,
  fetchSessionSnapshot,
  listAiModels,
  listMcpServers,
  listenToAssistantEvents,
  refreshMcpServer,
  removeMcpServer,
  saveAccessDefaults,
  selectMcpTools,
  sendTurn,
  setChatAccess,
  signInMcpServer,
  signOutMcpServer,
  stopOperation,
  stopTurn,
} from '../../lib/ai-commands'
import {
  OLLAMA_ENDPOINT,
  SAMPLE_ACCESS_DEFAULTS,
  SAMPLE_ACCESS_SNAPSHOT,
  SAMPLE_ACTIVITY_SNAPSHOT,
  SAMPLE_APPROVAL_DECISION,
  SAMPLE_ASSISTANT_EVENT,
  SAMPLE_AUTHENTICATE_MCP_REQUEST,
  SAMPLE_CHAT_ACCESS_REQUEST,
  SAMPLE_CHAT_KEY,
  SAMPLE_CONFIGURE_MCP_REQUEST,
  SAMPLE_CREATE_CHAT_REQUEST,
  SAMPLE_ENABLE_MCP_REQUEST,
  SAMPLE_MCP_SERVER,
  SAMPLE_MODELS,
  SAMPLE_SELECT_MCP_TOOLS_REQUEST,
  SAMPLE_SEND_TURN_REQUEST,
  SAMPLE_SENT_TURN,
  SAMPLE_SESSION_SNAPSHOT,
  SERVER_ID,
  UNREACHABLE_ENDPOINT,
} from './ai-commands.fixtures'

beforeEach(() => {
  vi.clearAllMocks()
})

describe('listAiModels', () => {
  it('returns models from the backend and handles connection errors', async () => {
    ipc.override('list_ai_models', () => ({ models: SAMPLE_MODELS }))

    const result = await listAiModels(OLLAMA_ENDPOINT)

    expect(ipc.calls('list_ai_models')).toEqual([{ endpoint: OLLAMA_ENDPOINT }])
    expect(result).toEqual({ models: SAMPLE_MODELS })

    ipc.override('list_ai_models', () => {
      throw new Error('Connection refused')
    })

    const failed = await listAiModels(UNREACHABLE_ENDPOINT)

    expect(failed).toEqual({ models: [], error: 'Connection refused' })
    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'error',
      message: '[ai-commands] Failed to list AI models: Connection refused',
    })
  })
})

describe('assistant session and activity commands', () => {
  it('dispatches session lifecycle, turn, access, approval and activity payloads', async () => {
    ipc.override('assistant_session_snapshot', () => SAMPLE_SESSION_SNAPSHOT)
    ipc.override('assistant_create_chat', () => SAMPLE_SESSION_SNAPSHOT)
    ipc.override('assistant_delete_chat', () => SAMPLE_SESSION_SNAPSHOT)
    ipc.override('assistant_send_turn', () => SAMPLE_SENT_TURN)
    ipc.override('assistant_stop_turn', () => true)
    ipc.override('assistant_set_chat_access', () => SAMPLE_ACCESS_SNAPSHOT)
    ipc.override('assistant_access_defaults', () => SAMPLE_ACCESS_DEFAULTS)
    ipc.override('assistant_set_access_defaults', () => SAMPLE_ACCESS_DEFAULTS)
    ipc.override('assistant_activity', () => SAMPLE_ACTIVITY_SNAPSHOT)
    ipc.override('assistant_stop_operation', () => true)

    expect(await fetchSessionSnapshot('conn-1')).toEqual(SAMPLE_SESSION_SNAPSHOT)
    expect(await createChat(SAMPLE_CREATE_CHAT_REQUEST)).toEqual(SAMPLE_SESSION_SNAPSHOT)
    expect(await deleteChat(SAMPLE_CHAT_KEY)).toEqual(SAMPLE_SESSION_SNAPSHOT)
    expect(await sendTurn(SAMPLE_SEND_TURN_REQUEST)).toEqual(SAMPLE_SENT_TURN)
    expect(await stopTurn(SAMPLE_CHAT_KEY)).toBe(true)
    expect(await setChatAccess(SAMPLE_CHAT_ACCESS_REQUEST)).toEqual(SAMPLE_ACCESS_SNAPSHOT)
    await decideApproval(SAMPLE_APPROVAL_DECISION)
    expect(await fetchAccessDefaults()).toEqual(SAMPLE_ACCESS_DEFAULTS)
    expect(await saveAccessDefaults(SAMPLE_ACCESS_DEFAULTS)).toEqual(SAMPLE_ACCESS_DEFAULTS)
    expect(await fetchActivity()).toEqual(SAMPLE_ACTIVITY_SNAPSHOT)
    expect(await stopOperation('op-1')).toBe(true)

    expect(ipc.calls('assistant_session_snapshot')).toEqual([{ connectionId: 'conn-1' }])
    expect(ipc.payloads('assistant_create_chat')).toEqual([SAMPLE_CREATE_CHAT_REQUEST])
    expect(ipc.payloads('assistant_delete_chat')).toEqual([SAMPLE_CHAT_KEY])
    expect(ipc.payloads('assistant_send_turn')).toEqual([SAMPLE_SEND_TURN_REQUEST])
    expect(ipc.payloads('assistant_stop_turn')).toEqual([SAMPLE_CHAT_KEY])
    expect(ipc.payloads('assistant_set_chat_access')).toEqual([SAMPLE_CHAT_ACCESS_REQUEST])
    expect(ipc.payloads('assistant_decide_approval')).toEqual([SAMPLE_APPROVAL_DECISION])
    expect(ipc.payloads('assistant_set_access_defaults')).toEqual([SAMPLE_ACCESS_DEFAULTS])
    expect(ipc.calls('assistant_stop_operation')).toEqual([{ operationId: 'op-1' }])
  })
})

describe('assistant MCP commands and events', () => {
  it('dispatches all remote MCP server configuration, auth and tool commands', async () => {
    const servers = [SAMPLE_MCP_SERVER]
    ipc.override('assistant_mcp_servers', () => servers)
    ipc.override('assistant_configure_mcp_server', () => servers)
    ipc.override('assistant_remove_mcp_server', () => [])
    ipc.override('assistant_enable_mcp_server', () => servers)
    ipc.override('assistant_authenticate_mcp_server', () => servers)
    ipc.override('assistant_sign_in_mcp_server', () => servers)
    ipc.override('assistant_sign_out_mcp_server', () => servers)
    ipc.override('assistant_refresh_mcp_server', () => servers)
    ipc.override('assistant_select_mcp_tools', () => servers)

    expect(await listMcpServers()).toEqual(servers)
    expect(await configureMcpServer(SAMPLE_CONFIGURE_MCP_REQUEST)).toEqual(servers)
    expect(await removeMcpServer(SERVER_ID)).toEqual([])
    expect(await enableMcpServer(SAMPLE_ENABLE_MCP_REQUEST)).toEqual(servers)
    expect(await authenticateMcpServer(SAMPLE_AUTHENTICATE_MCP_REQUEST)).toEqual(servers)
    expect(await signInMcpServer(SERVER_ID)).toEqual(servers)
    expect(await signOutMcpServer(SERVER_ID)).toEqual(servers)
    expect(await refreshMcpServer(SERVER_ID)).toEqual(servers)
    expect(await selectMcpTools(SAMPLE_SELECT_MCP_TOOLS_REQUEST)).toEqual(servers)

    expect(ipc.payloads('assistant_configure_mcp_server')).toEqual([SAMPLE_CONFIGURE_MCP_REQUEST])
    expect(ipc.calls('assistant_remove_mcp_server')).toEqual([{ serverId: SERVER_ID }])
    expect(ipc.payloads('assistant_enable_mcp_server')).toEqual([SAMPLE_ENABLE_MCP_REQUEST])
    expect(ipc.payloads('assistant_authenticate_mcp_server')).toEqual([
      SAMPLE_AUTHENTICATE_MCP_REQUEST,
    ])
    expect(ipc.calls('assistant_sign_in_mcp_server')).toEqual([{ serverId: SERVER_ID }])
    expect(ipc.calls('assistant_sign_out_mcp_server')).toEqual([{ serverId: SERVER_ID }])
    expect(ipc.calls('assistant_refresh_mcp_server')).toEqual([{ serverId: SERVER_ID }])
    expect(ipc.payloads('assistant_select_mcp_tools')).toEqual([SAMPLE_SELECT_MCP_TOOLS_REQUEST])
  })

  it('forwards assistant-event payloads to listeners and tears down on unlisten', async () => {
    const received = vi.fn()
    const unlisten = await listenToAssistantEvents(received)

    await ipc.emit(ASSISTANT_EVENT_NAME, SAMPLE_ASSISTANT_EVENT)
    expect(received).toHaveBeenCalledWith(SAMPLE_ASSISTANT_EVENT)

    unlisten()
    await ipc.emit(ASSISTANT_EVENT_NAME, SAMPLE_ASSISTANT_EVENT)
    expect(received.mock.calls).toEqual([[SAMPLE_ASSISTANT_EVENT]])
  })
})
