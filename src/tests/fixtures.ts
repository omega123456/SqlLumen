import { getUnixTime } from 'date-fns'
import { EMPTY_CHAT_CONTEXT } from '../lib/ai-commands'
import {
  COMPLETED_COPY_PROGRESS,
  DEFAULT_COPYABLE_OBJECTS,
  DEFAULT_LOG_PAGE,
  DEFAULT_SESSION_SNAPSHOT_SUMMARIES,
  EMPTY_HISTORY_PAGE,
  MOCK_CONNECTION_PROFILE,
  MOCK_CONNECTION_TEST_RESULT,
} from './helpers/default-ipc-data-fixtures'
import { DEFAULT_IPC_QUERY_FIXTURES, type IpcHandler } from './helpers/default-ipc-query-fixtures'
import {
  COPY_TO_HOST_START_JOB_ID,
  DEFAULT_APP_INFO,
  SQL_DUMP_JOB_ID,
  SQL_IMPORT_JOB_ID,
} from './helpers/shared-ipc-fixtures'
import { PLUGIN_DIALOG_OPEN_COMMAND } from './helpers/test-constants'

const MOCK_UPDATER_BYTES_RID = 201
const DEFAULT_EXPORTED_LOG_COUNT = 2
const NEXT_ASSISTANT_SEQUENCE = 2

export type { IpcHandler }

export const IPC_FIXTURES: Record<string, IpcHandler> = {
  // mockIPC's shouldMockEvents handles listen/unlisten itself; these two entries are only fallbacks.
  'plugin:event|listen': (args) => args?.handler ?? null,
  'plugin:event|unlisten': () => null,

  'plugin:updater|check': () => null,
  'plugin:updater|download_and_install': () => null,
  'plugin:updater|download': () => MOCK_UPDATER_BYTES_RID,
  'plugin:updater|install': () => null,

  'plugin:os|platform': () => 'linux',

  'plugin:process|relaunch': () => null,
  'plugin:process|restart': () => null,

  'plugin:clipboard-manager|write-text': () => null,
  'plugin:clipboard-manager|read-text': () => '',

  [PLUGIN_DIALOG_OPEN_COMMAND]: () => null,
  'plugin:dialog|save': () => null,

  'plugin:resources|close': () => null,

  log_frontend: () => undefined,
  list_logs: () => structuredClone(DEFAULT_LOG_PAGE),
  export_logs: () => DEFAULT_EXPORTED_LOG_COUNT,

  get_setting: () => null,
  set_setting: () => undefined,
  get_all_settings: () => ({}),

  get_app_info: () => ({ ...DEFAULT_APP_INFO }),

  set_window_theme: () => undefined,
  'plugin:webview|set_webview_zoom': () => undefined,
  get_window_backdrop: () => 'solid',

  save_connection: () => 'conn-mock-new',
  get_connection: () => ({ ...MOCK_CONNECTION_PROFILE }),
  list_connections: () => [],
  update_connection: () => undefined,
  delete_connection: () => undefined,

  create_connection_group: () => 'grp-mock-new',
  list_connection_groups: () => [],
  update_connection_group: () => undefined,
  delete_connection_group: () => undefined,

  test_connection: () => ({ ...MOCK_CONNECTION_TEST_RESULT }),
  open_connection: () => ({
    sessionId: 'session-mock-1',
    serverVersion: '8.0.33-mock',
    lastConnectedAt: '2025-01-01T00:00:00.000000+00:00',
  }),
  close_connection: () => undefined,
  get_connection_status: () => 'connected',
  list_open_connection_sessions: () => [],

  load_schema_cache_snapshot: () => null,
  save_schema_cache_snapshot: () => undefined,

  list_databases: () => [],
  list_schema_objects: () => [],
  list_columns: () => [],
  get_schema_info: () => ({
    columns: [],
    indexes: [],
    foreignKeys: [],
    ddl: '',
    metadata: null,
  }),
  get_database_details: () => ({
    name: 'mock_db',
    defaultCharacterSet: 'utf8mb4',
    defaultCollation: 'utf8mb4_general_ci',
  }),
  list_charsets: () => [],
  list_collations: () => [],
  get_table_foreign_keys: () => [],

  create_database: () => undefined,
  drop_database: () => undefined,
  alter_database: () => undefined,
  rename_database: () => undefined,
  drop_table: () => undefined,
  truncate_table: () => undefined,
  rename_table: () => undefined,

  ...DEFAULT_IPC_QUERY_FIXTURES,

  load_table_for_designer: () => ({
    tableName: '__new_table__',
    columns: [],
    indexes: [],
    foreignKeys: [],
    properties: {
      engine: 'InnoDB',
      charset: 'utf8mb4',
      collation: 'utf8mb4_unicode_ci',
      autoIncrement: 1,
      rowFormat: 'DYNAMIC',
      comment: '',
    },
  }),
  generate_table_ddl: () => ({
    ddl: 'CREATE TABLE `mock_table` (`id` INT NOT NULL);',
    warnings: [],
  }),
  apply_table_ddl: () => undefined,

  get_object_body: () => 'CREATE ...',
  save_object: () => ({
    success: true,
    errorMessage: null,
    dropSucceeded: true,
    savedObjectName: 'mock_object',
  }),
  drop_object: () => undefined,
  get_routine_parameters: () => [],
  get_routine_parameters_with_return_type: () => ({ parameters: [], found: false }),

  list_exportable_objects: () => [],
  start_sql_dump: () => SQL_DUMP_JOB_ID,
  get_dump_progress: () => ({
    jobId: SQL_DUMP_JOB_ID,
    status: 'completed',
    tablesTotal: 0,
    tablesDone: 0,
    currentTable: null,
    bytesWritten: 0,
    rowsExported: 0,
    errorMessage: null,
    cancelRequested: false,
  }),
  cancel_dump: () => null,
  start_sql_import: () => SQL_IMPORT_JOB_ID,
  get_import_progress: () => ({
    jobId: SQL_IMPORT_JOB_ID,
    status: 'completed',
    statementsTotal: 0,
    statementsDone: 0,
    errors: [],
    stopOnError: true,
    cancelRequested: false,
  }),
  cancel_import: () => undefined,

  list_copyable_objects: () => structuredClone(DEFAULT_COPYABLE_OBJECTS),
  start_copy_to_host: () => COPY_TO_HOST_START_JOB_ID,
  get_copy_progress: () => ({ ...COMPLETED_COPY_PROGRESS }),
  cancel_copy: () => null,

  get_processlist: () => [],
  kill_queries: () => [],

  list_history: () => structuredClone(EMPTY_HISTORY_PAGE),
  delete_history_entry: () => true,
  clear_history: () => 0,

  create_favorite: () => 1,
  list_favorites: () => [],
  update_favorite: () => true,
  delete_favorite: () => true,

  list_ai_models: () => ({ models: [] }),
  assistant_session_snapshot: () => null,
  assistant_create_chat: () => ({
    session: 'session-mock-1',
    info: { connectionId: 'conn-mock-1', profileId: 'profile-mock-1', label: 'Mock' },
    lastSequence: 1,
    chats: [
      {
        chat: 'chat-mock-1',
        title: 'New chat',
        createdAt: '2026-12-14T10:00:00.000000+00:00',
        access: {
          overrides: { allowSelect: 'inherit', requireApproval: 'inherit' },
          defaults: { allowSelect: false, requireApproval: true },
          effective: { schemaInspection: true, allowSelect: false, requireApproval: true },
          revision: { global: 1, chat: 1 },
        },
        activeTurn: null,
        attachment: null,
        transcript: { exchanges: [] },
        summary: null,
        context: EMPTY_CHAT_CONTEXT,
        results: [],
      },
    ],
    pendingApprovals: [],
    operations: [],
  }),
  assistant_delete_chat: () => ({
    session: 'session-mock-1',
    info: { connectionId: 'conn-mock-1', profileId: 'profile-mock-1', label: 'Mock' },
    lastSequence: NEXT_ASSISTANT_SEQUENCE,
    chats: [],
    pendingApprovals: [],
    operations: [],
  }),
  assistant_send_turn: () => ({
    turn: 'turn-mock-1',
    snapshot: {
      session: 'session-mock-1',
      info: { connectionId: 'conn-mock-1', profileId: 'profile-mock-1', label: 'Mock' },
      lastSequence: NEXT_ASSISTANT_SEQUENCE,
      chats: [],
      pendingApprovals: [],
      operations: [],
    },
  }),
  assistant_stop_turn: () => true,
  assistant_set_chat_access: () => ({
    overrides: { allowSelect: 'on', requireApproval: 'inherit' },
    defaults: { allowSelect: false, requireApproval: true },
    effective: { schemaInspection: true, allowSelect: true, requireApproval: true },
    revision: { global: 1, chat: NEXT_ASSISTANT_SEQUENCE },
  }),
  assistant_set_chat_reasoning: () => null,
  assistant_decide_approval: () => undefined,
  assistant_access_defaults: () => ({ allowSelect: false, requireApproval: true }),
  assistant_set_access_defaults: (args) => {
    const payload = args?.payload as { allowSelect: boolean; requireApproval: boolean } | undefined
    return payload ?? { allowSelect: false, requireApproval: true }
  },
  assistant_activity: () => ({
    lastSequence: 0,
    sessions: [],
    pendingApprovals: [],
    operations: [],
  }),
  assistant_stop_operation: () => true,
  assistant_mcp_servers: () => [],
  assistant_configure_mcp_server: () => [],
  assistant_remove_mcp_server: () => [],
  assistant_enable_mcp_server: () => [],
  assistant_authenticate_mcp_server: () => [],
  assistant_sign_in_mcp_server: () => [],
  assistant_sign_out_mcp_server: () => [],
  assistant_refresh_mcp_server: () => [],
  assistant_select_mcp_tools: () => [],

  build_schema_index: () => null,
  force_rebuild_schema_index: () => null,
  get_index_status: () => ({ status: 'not_configured' }),
  invalidate_schema_index: () => null,
  list_indexed_tables: () => [],

  save_memory: () => ({
    id: 1,
    scope: 'connection',
    connectionId: 'conn-mock-1',
    groupId: null,
    memoryType: 'domain',
    summary: '',
    content: '',
    createdAt: getUnixTime(new Date()),
    updatedAt: getUnixTime(new Date()),
    source: 'manual',
  }),
  update_memory: () => ({
    id: 1,
    scope: 'connection',
    connectionId: 'conn-mock-1',
    groupId: null,
    memoryType: 'domain',
    summary: '',
    content: '',
    createdAt: getUnixTime(new Date()),
    updatedAt: getUnixTime(new Date()),
    source: 'manual',
  }),
  list_global_memories: () => [],
  list_group_memories: () => [],
  list_connection_memories: () => [],
  move_memory: () => ({
    id: 1,
    scope: 'global',
    connectionId: null,
    groupId: null,
    memoryType: 'domain',
    summary: '',
    content: '',
    createdAt: getUnixTime(new Date()),
    updatedAt: getUnixTime(new Date()),
    source: 'manual',
  }),
  delete_memory: () => null,
  search_memories: () => [],
  reembed_all_memories: () => null,
  list_ai_instructions: () => [],
  save_ai_instructions: () => [],
  preview_ai_instructions: () => ({ entries: [], composed: null, tokens: 0 }),
  list_ai_skills: () => [],
  save_ai_skill: () => null,
  delete_ai_skill: () => null,
  list_effective_skills: () => ({ skills: [], overridden: [] }),

  create_session_snapshot: () => 1,
  list_session_snapshots: () => structuredClone(DEFAULT_SESSION_SNAPSHOT_SUMMARIES),
  get_session_snapshot: () =>
    JSON.stringify({
      version: 1,
      activeConnectionIndex: 0,
      connections: [{ profileId: 'conn-mock-1', activeTabIndex: 0, tabs: [] }],
    }),
  delete_session_snapshot: () => undefined,
}
