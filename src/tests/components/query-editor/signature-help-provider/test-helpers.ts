import { vi } from 'vitest'
import * as monaco from 'monaco-editor'
import '../../../../components/query-editor/signature-help-provider'
import * as RoutineParameterCacheModule from '../../../../components/query-editor/routine-parameter-cache'
import * as SchemaMetadataCacheModule from '../../../../components/query-editor/schema-metadata-cache'
import * as SchemaCacheBootstrapModule from '../../../../lib/schema-cache-bootstrap'
import * as CompletionServiceModule from '../../../../components/query-editor/completion-service'
import * as ConnectionStoreModule from '../../../../stores/connection-store'
import { requireDefined } from '../../../helpers/assertion-utils'
import { makeActiveConnection, resetConnectionStore } from '../../../helpers/connection-test-utils'
import {
  EMPTY_SCHEMA_CACHE,
  EMPTY_SIGNATURE_HELP_CONTEXT,
  makeMonacoPosition,
  makeMonacoTextModel,
  spiedFn,
} from '../../../helpers/monaco-fakes'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

export const POSITION_AFTER_THREE_CHARACTERS = 3
export const registrationCalls = vi.mocked(monaco.languages.registerSignatureHelpProvider).mock
  .calls
export const capturedProvider = registrationCalls[0][1]

export function mockModel(sql: string): monaco.editor.ITextModel {
  return makeMonacoTextModel(sql, {
    uri: 'file:///test.sql',
    getOffsetAt: () => sql.length,
  })
}

export function mockToken(cancelled = false) {
  return { isCancellationRequested: cancelled, onCancellationRequested: vi.fn() }
}

export function documentationText(
  documentation: string | monaco.IMarkdownString | undefined
): string {
  if (!documentation) return ''
  if (typeof documentation === 'string') return documentation
  return documentation.value
}

export async function provideHelp(
  sql: string,
  token: monaco.CancellationToken = mockToken()
): Promise<monaco.languages.SignatureHelpResult | null | undefined> {
  return capturedProvider.provideSignatureHelp(
    mockModel(sql),
    makeMonacoPosition(),
    token,
    EMPTY_SIGNATURE_HELP_CONTEXT
  )
}

export async function requireHelp(sql: string): Promise<monaco.languages.SignatureHelpResult> {
  return requireDefined(await provideHelp(sql), `signature help for "${sql}"`)
}

export function setSessionDatabase(sessionDatabase: string): void {
  ConnectionStoreModule.useConnectionStore.setState({
    activeConnections: {
      [TEST_CONNECTION_ID]: makeActiveConnection({ sessionDatabase: sessionDatabase }),
    },
  })
}

export function mockGetRoutineParameters() {
  return spiedFn(RoutineParameterCacheModule, 'getRoutineParameters')
}

export function mockGetCache() {
  return spiedFn(SchemaMetadataCacheModule, 'getCache')
}

export function mockGetPendingLoad() {
  return spiedFn(SchemaMetadataCacheModule, 'getPendingLoad')
}

export function mockGetModelConnectionId() {
  return spiedFn(CompletionServiceModule, 'getModelConnectionId')
}

export function setUpSignatureHelpTest(): void {
  vi.spyOn(RoutineParameterCacheModule, 'getRoutineParameters').mockReset().mockResolvedValue(null)
  vi.spyOn(SchemaMetadataCacheModule, 'getCache')
    .mockReset()
    .mockReturnValue({ ...EMPTY_SCHEMA_CACHE, status: 'ready' })
  vi.spyOn(SchemaMetadataCacheModule, 'getPendingLoad').mockReset().mockReturnValue(null)
  vi.spyOn(SchemaMetadataCacheModule, 'loadCache').mockReset().mockResolvedValue(undefined)
  vi.spyOn(SchemaCacheBootstrapModule, 'getPendingBootstrap').mockReset().mockReturnValue(null)
  vi.spyOn(CompletionServiceModule, 'getModelConnectionId').mockReset().mockReturnValue(undefined)
  vi.spyOn(CompletionServiceModule, 'getSelectedDatabase').mockReset().mockReturnValue(null)

  resetConnectionStore()
}
