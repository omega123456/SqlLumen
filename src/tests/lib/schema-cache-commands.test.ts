import { describe, it, expect } from 'vitest'

import { ipc } from '../ipc-mock'
import { loadSchemaCacheSnapshot, saveSchemaCacheSnapshot } from '../../lib/schema-cache-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

describe('schema-cache-commands', () => {
  it('loads and saves a schema cache snapshot for a connection', async () => {
    ipc.override('load_schema_cache_snapshot', () => '{"tables":[]}')

    await expect(loadSchemaCacheSnapshot(TEST_CONNECTION_ID)).resolves.toBe('{"tables":[]}')
    expect(ipc.calls('load_schema_cache_snapshot')).toEqual([{ connectionId: TEST_CONNECTION_ID }])

    await expect(
      saveSchemaCacheSnapshot(TEST_CONNECTION_ID, '{"tables":["users"]}')
    ).resolves.toBeUndefined()
    expect(ipc.payloads('save_schema_cache_snapshot')).toEqual([
      {
        connectionId: TEST_CONNECTION_ID,
        snapshotJson: '{"tables":["users"]}',
      },
    ])
  })
})
