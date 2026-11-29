import { vi } from 'vitest'
import type { SchemaMetadataFull } from '../../../../types/schema'
import * as QueryCommandsModule from '../../../../lib/query-commands'
import { spiedFn } from '../../../helpers/monaco-fakes'
import { _clearAllCaches } from '../../../../components/query-editor/schema-metadata-cache'

export function namesOf(items: Array<{ name: string }>): string[] {
  return items.map((item) => item.name)
}

export function mockMetadata(partial: Partial<SchemaMetadataFull>): SchemaMetadataFull {
  return {
    databases: [],
    tables: {},
    views: {},
    columns: {},
    routines: {},
    triggers: {},
    foreignKeys: {},
    indexes: {},
    ...partial,
  }
}

export function mockFetchSchema() {
  return spiedFn(QueryCommandsModule, 'fetchSchemaMetadataFull')
}

export function resetSchemaCacheMocks() {
  _clearAllCaches()
  vi.spyOn(QueryCommandsModule, 'fetchSchemaMetadataFull')
    .mockReset()
    .mockResolvedValue(mockMetadata({}))
}
