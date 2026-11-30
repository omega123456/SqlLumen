import { describe, it, expect } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  createSessionSnapshot,
  deleteSessionSnapshot,
  getSessionSnapshot,
  listSessionSnapshots,
} from '../../lib/session-snapshot-commands'
import {
  MANUAL_SNAPSHOT_ARGS,
  SAMPLE_SNAPSHOT_SUMMARIES,
} from './session-snapshot-commands.fixtures'

const CREATED_SNAPSHOT_ID = 42
const EXISTING_SNAPSHOT_ID = 7
const MISSING_SNAPSHOT_ID = 99
const DELETED_SNAPSHOT_ID = 3

describe('createSessionSnapshot', () => {
  it('invokes create_session_snapshot with the full argument shape and returns the new id', async () => {
    ipc.override('create_session_snapshot', () => CREATED_SNAPSHOT_ID)

    const id = await createSessionSnapshot(MANUAL_SNAPSHOT_ARGS)

    expect(id).toBe(CREATED_SNAPSHOT_ID)
    expect(ipc.payloads('create_session_snapshot')).toEqual([MANUAL_SNAPSHOT_ARGS])
  })
})

describe('listSessionSnapshots', () => {
  it('invokes list_session_snapshots and returns the typed summaries', async () => {
    ipc.override('list_session_snapshots', () => SAMPLE_SNAPSHOT_SUMMARIES)

    const result = await listSessionSnapshots()

    expect(result).toEqual(SAMPLE_SNAPSHOT_SUMMARIES)
    expect(ipc.calls('list_session_snapshots')).toEqual([{}])
  })
})

describe('getSessionSnapshot', () => {
  it('invokes get_session_snapshot with the id and returns the state JSON string', async () => {
    const stateJson = '{"version":1,"connections":[]}'
    ipc.override('get_session_snapshot', () => stateJson)

    const result = await getSessionSnapshot(EXISTING_SNAPSHOT_ID)

    expect(result).toBe(stateJson)
    expect(ipc.calls('get_session_snapshot')).toEqual([{ id: EXISTING_SNAPSHOT_ID }])
  })

  it('returns null when the snapshot no longer exists', async () => {
    ipc.override('get_session_snapshot', () => null)

    const result = await getSessionSnapshot(MISSING_SNAPSHOT_ID)

    expect(result).toBeNull()
    expect(ipc.calls('get_session_snapshot')).toEqual([{ id: MISSING_SNAPSHOT_ID }])
  })
})

describe('deleteSessionSnapshot', () => {
  it('invokes delete_session_snapshot with the id and resolves void', async () => {
    ipc.override('delete_session_snapshot', () => undefined)

    await expect(deleteSessionSnapshot(DELETED_SNAPSHOT_ID)).resolves.toBeUndefined()
    expect(ipc.calls('delete_session_snapshot')).toEqual([{ id: DELETED_SNAPSHOT_ID }])
  })
})
