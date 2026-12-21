import { listen } from '@tauri-apps/api/event'

import { logFrontend } from './app-log-commands'
import { toErrorMessage } from './error-message'
import { invokeArgumentCommand, invokeCommand, NO_ARGUMENTS } from './ipc/dispatch'

import type {
  AccessDefaults,
  ActivitySnapshot,
  AiModelInfo,
  ApprovalDecisionInput,
  AssistantEvent,
  AuthenticateMcpServerRequest,
  ChatAccessRequest,
  ChatAccessSnapshot,
  ChatContext,
  ChatKey,
  ChatReasoningRequest,
  ConfigureMcpServerRequest,
  CreateChatRequest,
  EnableMcpServerRequest,
  McpServerSnapshot,
  ReasoningLevel,
  SelectMcpToolsRequest,
  SendTurnRequest,
  SentTurn,
  SessionSnapshot,
} from '../types/assistant'

export type * from '../types/assistant'

export const ASSISTANT_EVENT_NAME = 'assistant-event'

export const EMPTY_CHAT_CONTEXT: ChatContext = { usage: null, compaction: null }

export interface ListAiModelsResult {
  models: AiModelInfo[]
  error?: string
}

export async function listAiModels(endpoint: string): Promise<ListAiModelsResult> {
  try {
    const response = await invokeArgumentCommand({
      command: 'list_ai_models',
      argument: { endpoint },
    })
    return { models: response.models }
  } catch (error) {
    const errorMessage = toErrorMessage(error)
    logFrontend('error', `[ai-commands] Failed to list AI models: ${errorMessage}`)
    return { models: [], error: errorMessage }
  }
}

export function fetchSessionSnapshot(connectionId: string): Promise<SessionSnapshot | null> {
  return invokeArgumentCommand({
    command: 'assistant_session_snapshot',
    argument: { connectionId },
  })
}

export function createChat(request: CreateChatRequest): Promise<SessionSnapshot> {
  return invokeCommand({ command: 'assistant_create_chat', payload: request })
}

export function deleteChat(key: ChatKey): Promise<SessionSnapshot> {
  return invokeCommand({ command: 'assistant_delete_chat', payload: key })
}

export function sendTurn(request: SendTurnRequest): Promise<SentTurn> {
  return invokeCommand({ command: 'assistant_send_turn', payload: request })
}

export function stopTurn(key: ChatKey): Promise<boolean> {
  return invokeCommand({ command: 'assistant_stop_turn', payload: key })
}

export function setChatAccess(request: ChatAccessRequest): Promise<ChatAccessSnapshot> {
  return invokeCommand({ command: 'assistant_set_chat_access', payload: request })
}

export function setChatReasoning(request: ChatReasoningRequest): Promise<ReasoningLevel | null> {
  return invokeCommand({ command: 'assistant_set_chat_reasoning', payload: request })
}

export function decideApproval(input: ApprovalDecisionInput): Promise<void> {
  return invokeCommand({ command: 'assistant_decide_approval', payload: input })
}

export function fetchAccessDefaults(): Promise<AccessDefaults> {
  return invokeArgumentCommand({ command: 'assistant_access_defaults', argument: NO_ARGUMENTS })
}

export function saveAccessDefaults(defaults: AccessDefaults): Promise<AccessDefaults> {
  return invokeCommand({ command: 'assistant_set_access_defaults', payload: defaults })
}

export function fetchActivity(): Promise<ActivitySnapshot> {
  return invokeArgumentCommand({ command: 'assistant_activity', argument: NO_ARGUMENTS })
}

export function stopOperation(operationId: string): Promise<boolean> {
  return invokeArgumentCommand({ command: 'assistant_stop_operation', argument: { operationId } })
}

export function listMcpServers(): Promise<McpServerSnapshot[]> {
  return invokeArgumentCommand({ command: 'assistant_mcp_servers', argument: NO_ARGUMENTS })
}

export function configureMcpServer(
  request: ConfigureMcpServerRequest
): Promise<McpServerSnapshot[]> {
  return invokeCommand({ command: 'assistant_configure_mcp_server', payload: request })
}

export function removeMcpServer(serverId: string): Promise<McpServerSnapshot[]> {
  return invokeArgumentCommand({ command: 'assistant_remove_mcp_server', argument: { serverId } })
}

export function enableMcpServer(request: EnableMcpServerRequest): Promise<McpServerSnapshot[]> {
  return invokeCommand({ command: 'assistant_enable_mcp_server', payload: request })
}

export function authenticateMcpServer(
  request: AuthenticateMcpServerRequest
): Promise<McpServerSnapshot[]> {
  return invokeCommand({ command: 'assistant_authenticate_mcp_server', payload: request })
}

export function signInMcpServer(serverId: string): Promise<McpServerSnapshot[]> {
  return invokeArgumentCommand({ command: 'assistant_sign_in_mcp_server', argument: { serverId } })
}

export function signOutMcpServer(serverId: string): Promise<McpServerSnapshot[]> {
  return invokeArgumentCommand({
    command: 'assistant_sign_out_mcp_server',
    argument: { serverId },
  })
}

export function refreshMcpServer(serverId: string): Promise<McpServerSnapshot[]> {
  return invokeArgumentCommand({
    command: 'assistant_refresh_mcp_server',
    argument: { serverId },
  })
}

export function selectMcpTools(request: SelectMcpToolsRequest): Promise<McpServerSnapshot[]> {
  return invokeCommand({ command: 'assistant_select_mcp_tools', payload: request })
}

export function listenToAssistantEvents(
  onEvent: (event: AssistantEvent) => void
): Promise<() => void> {
  return listen<AssistantEvent>(ASSISTANT_EVENT_NAME, (event) => onEvent(event.payload))
}
