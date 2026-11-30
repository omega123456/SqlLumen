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

export type CompletionServiceArguments = Parameters<CompletionService>

export type CompletionResult = Awaited<ReturnType<CompletionService>>

export function getLabel(item: ICompletionItem): string {
  if (typeof item.label === 'string') return item.label
  return item.label.label
}

export function unwrapResult(result: CompletionResult): ICompletionItem[] {
  return Array.isArray(result) ? result : result.suggestions
}

export function createMockModel(text: string, uri = 'inmemory://model/1') {
  return makeFakeMonacoModel(text, { uri: uri })
}

export function editorPosition(lineNumber: number, column: number) {
  return { lineNumber, column }
}

export function atEndOfLine(text: string, lineText: string) {
  const lineIndex = text.split('\n').indexOf(lineText)
  return editorPosition(lineIndex + 1, lineText.length + 1)
}

export function atEndOf(text: string) {
  const lines = text.split('\n')
  const lastLine = lines[lines.length - 1]
  return editorPosition(lines.length, lastLine.length + 1)
}

export function completionContext(triggerCharacter?: string) {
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
    completionContext(options.triggerChar) as CompletionServiceArguments[2],
    options.suggestions as CompletionServiceArguments[3],
    (options.entities ?? null) as CompletionServiceArguments[4],
    options.snippets
  )
  return unwrapResult(result)
}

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
