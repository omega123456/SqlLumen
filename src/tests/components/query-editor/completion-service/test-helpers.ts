import type { NodeType } from '../../../../types/schema'
import { resetConnectionStore } from '../../../helpers/connection-test-utils'
import { spyOnEmptySchemaCache } from '../../../helpers/monaco-fakes'
import { vi } from 'vitest'
import * as SchemaMetadataCacheModule from '../../../../components/query-editor/schema-metadata-cache'
import * as SchemaStoreModule from '../../../../stores/schema-store'
import * as ConnectionStoreModule from '../../../../stores/connection-store'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { makeFakeMonacoModel, makeParsedEntity, spiedFn } from '../../../helpers/monaco-fakes'
import { completionService } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import type { CompletionService, ICompletionItem } from 'monaco-sql-languages'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

// ---------------------------------------------------------------------------
// Helpers for working with completion items
// ---------------------------------------------------------------------------

export type CompletionServiceArguments = Parameters<CompletionService>

export type CompletionResult = Awaited<ReturnType<CompletionService>>

export function getLabel(item: ICompletionItem): string {
  if (typeof item.label === 'string') return item.label
  return item.label.label
}

export function unwrapResult(result: CompletionResult): ICompletionItem[] {
  return Array.isArray(result) ? result : result.suggestions
}

// ---------------------------------------------------------------------------
// Mock model / position / context builders
// ---------------------------------------------------------------------------

export function createMockModel(text: string, uri = 'inmemory://model/1') {
  return makeFakeMonacoModel(text, { uri: uri })
}

export function pos(lineNumber: number, column: number) {
  return { lineNumber, column }
}

export function atEndOfLine(text: string, lineText: string) {
  const lineIndex = text.split('\n').indexOf(lineText)
  return pos(lineIndex + 1, lineText.length + 1)
}

export function atEndOf(text: string) {
  const lines = text.split('\n')
  const lastLine = lines[lines.length - 1]
  return pos(lines.length, lastLine.length + 1)
}

export function ctx(triggerCharacter?: string) {
  return {
    triggerKind: triggerCharacter ? 1 : 0,
    triggerCharacter: triggerCharacter,
  }
}

export function buildSuggestions(
  overrides?: Partial<{
    syntax: Array<{ syntaxContextType: string; wordRanges: unknown[] }>
    keywords: string[]
  }>
) {
  return {
    syntax: [],
    keywords: [],
    ...overrides,
  }
}

export function buildEntity(type: EntityContextType, text: string, isContainCaret = false) {
  return makeParsedEntity({
    entityContextType: type,
    text: text,
    isContainCaret: isContainCaret,
  })
}

export interface CallServiceOptions {
  text: string
  position?: { lineNumber: number; column: number }
  suggestions: unknown
  entities?: unknown
  triggerChar?: string
  snippets?: CompletionServiceArguments[5]
  uri?: string
}

export async function callService(options: CallServiceOptions): Promise<ICompletionItem[]> {
  const model = createMockModel(options.text, options.uri ?? 'inmemory://model/1')
  const result = await completionService(
    model,
    (options.position ?? atEndOf(options.text)) as CompletionServiceArguments[1],
    ctx(options.triggerChar) as CompletionServiceArguments[2],
    options.suggestions as CompletionServiceArguments[3],
    (options.entities ?? null) as CompletionServiceArguments[4],
    options.snippets
  )
  return unwrapResult(result)
}

// ---------------------------------------------------------------------------
// Cache fixtures
// ---------------------------------------------------------------------------

export const READY_CACHE = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

export const READY_CACHE_WITH_SCOPED_OBJECTS = {
  status: 'ready' as const,
  databases: ['app_db', 'analytics_db'],
  tables: {
    app_db: [
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 1000, dataSize: 1048576 },
      { name: 'products', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 500, dataSize: 524288 },
      {
        name: 'user_activity_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
    analytics_db: [
      {
        name: 'events',
        engine: 'InnoDB',
        charset: 'utf8mb4',
        rowCount: 50000,
        dataSize: 10485760,
      },
      {
        name: 'event_rollup_view',
        engine: '',
        charset: 'utf8mb4',
        rowCount: 0,
        dataSize: 0,
      },
    ],
  },
  columns: {
    'app_db.users': [
      { name: 'id', dataType: 'int' },
      { name: 'email', dataType: 'varchar(255)' },
      { name: 'name', dataType: 'varchar(100)' },
    ],
    'app_db.products': [
      { name: 'id', dataType: 'int' },
      { name: 'title', dataType: 'varchar(200)' },
    ],
    'app_db.user_activity_view': [
      { name: 'user_id', dataType: 'int' },
      { name: 'last_seen_at', dataType: 'datetime' },
    ],
    'analytics_db.events': [
      { name: 'event_id', dataType: 'int' },
      { name: 'event_type', dataType: 'varchar(50)' },
    ],
    'analytics_db.event_rollup_view': [
      { name: 'event_total', dataType: 'bigint' },
      { name: 'event_day', dataType: 'date' },
    ],
  },
  routines: {
    app_db: [
      { name: 'get_user_count', routineType: 'FUNCTION' },
      { name: 'sp_cleanup', routineType: 'PROCEDURE' },
    ],
    analytics_db: [
      { name: 'get_event_total', routineType: 'FUNCTION' },
      { name: 'sp_archive_events', routineType: 'PROCEDURE' },
    ],
  },
  foreignKeys: {},
  indexes: {},
}

export const READY_CACHE_WITH_EMPTY_DB = {
  ...READY_CACHE_WITH_SCOPED_OBJECTS,
  databases: [...READY_CACHE_WITH_SCOPED_OBJECTS.databases, 'empty_db'],
  tables: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.tables,
    empty_db: [],
  },
  routines: {
    ...READY_CACHE_WITH_SCOPED_OBJECTS.routines,
    empty_db: [],
  },
}

export const EMPTY_CACHE = {
  status: 'empty' as const,
  databases: [],
  tables: {},
  columns: {},
  routines: {},
  foreignKeys: {},
  indexes: {},
}

// ---------------------------------------------------------------------------
// Accessor helpers for spied functions
// ---------------------------------------------------------------------------

export function mockGetCache() {
  return spiedFn(SchemaMetadataCacheModule, 'getCache')
}

export function mockGetPendingLoad() {
  return spiedFn(SchemaMetadataCacheModule, 'getPendingLoad')
}

export function mockLoadCache() {
  return spiedFn(SchemaMetadataCacheModule, 'loadCache')
}

export function mockUseSchemaStoreGetState() {
  return spiedFn(SchemaStoreModule.useSchemaStore, 'getState')
}

export function mockParseNodeId() {
  return spiedFn(SchemaStoreModule, 'parseNodeId')
}

export function setActiveConnectionDatabase(
  defaultDatabase: string | null,
  sessionDatabase: string | null | undefined = defaultDatabase
): void {
  ConnectionStoreModule.useConnectionStore.setState({
    activeConnections: {
      [TEST_CONNECTION_ID]: makeActiveConnection({
        profile: makeSavedConnection({ defaultDatabase: defaultDatabase }),
        sessionDatabase: sessionDatabase,
      }),
    },
  })
}

export function setUpCompletionServiceTest(): void {
  spyOnEmptySchemaCache()

  vi.spyOn(SchemaStoreModule.useSchemaStore, 'getState').mockReturnValue({
    ...SchemaStoreModule.useSchemaStore.getInitialState(),
    connectionStates: {},
  })
  vi.spyOn(SchemaStoreModule, 'parseNodeId').mockImplementation((nodeId: string) => {
    const [type, database, name] = nodeId.split(':')
    return {
      type: type as NodeType,
      database: database ?? '',
      name: name ?? '',
    }
  })

  resetConnectionStore()
}
