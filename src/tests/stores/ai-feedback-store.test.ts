import { describe, it, expect, beforeEach } from 'vitest'
import { useAiFeedbackStore } from '../../stores/ai-feedback-store'
import {
  dropExpiredEntries,
  recordAcceptedTables,
  weightedAcceptedTables,
} from '../../stores/ai-feedback-store/accepted-entries'
import { milliseconds } from 'date-fns'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

const SECOND_CONNECTION_ID = 'conn-2'
const THIRD_CONNECTION_ID = 'conn-3'
const EXPIRY_MINUTES = 30
const EXPIRED_AGE_MINUTES = 31
const HALF_EXPIRY_MINUTES = 15
const EXPIRY_MS = milliseconds({ minutes: EXPIRY_MINUTES })
const EXPIRED_AGE_MS = milliseconds({ minutes: EXPIRED_AGE_MINUTES })
const HALF_EXPIRY_MS = milliseconds({ minutes: HALF_EXPIRY_MINUTES })
const FRESH_WEIGHT_MIN = 0.99
const DECAYED_WEIGHT_MIN = 0.4
const DECAYED_WEIGHT_MAX = 0.6
const HALF_WEIGHT = 0.5
const SEEN_AT = 1_700_000_000_000

describe('ai-feedback-store', () => {
  beforeEach(() => {
    useAiFeedbackStore.setState({ entries: [] })
  })

  it('records accepted tables and retrieves them with weight', () => {
    const store = useAiFeedbackStore.getState()

    store.recordAccepted(TEST_CONNECTION_ID, [
      { dbName: 'db1', tableName: 'users' },
      { dbName: 'db1', tableName: 'orders' },
    ])

    const tables = store.getAcceptedTables(TEST_CONNECTION_ID)
    expect(tables).toEqual([
      { dbName: 'db1', tableName: 'users', weight: expect.any(Number) },
      { dbName: 'db1', tableName: 'orders', weight: expect.any(Number) },
    ])
    expect(tables[0].weight).toBeGreaterThan(FRESH_WEIGHT_MIN)
    expect(tables[1].weight).toBeGreaterThan(FRESH_WEIGHT_MIN)
  })

  it('entries for different connections are isolated', () => {
    const store = useAiFeedbackStore.getState()

    store.recordAccepted(TEST_CONNECTION_ID, [{ dbName: 'db1', tableName: 'users' }])
    store.recordAccepted(SECOND_CONNECTION_ID, [{ dbName: 'db2', tableName: 'products' }])

    expect(store.getAcceptedTables(TEST_CONNECTION_ID)).toEqual([
      { dbName: 'db1', tableName: 'users', weight: expect.any(Number) },
    ])
    expect(store.getAcceptedTables(SECOND_CONNECTION_ID)).toEqual([
      { dbName: 'db2', tableName: 'products', weight: expect.any(Number) },
    ])
    expect(store.getAcceptedTables(THIRD_CONNECTION_ID)).toEqual([])
  })

  it('entries age out after 30 minutes', () => {
    const store = useAiFeedbackStore.getState()

    useAiFeedbackStore.setState({
      entries: [
        {
          dbName: 'db1',
          tableName: 'old_table',
          connectionId: TEST_CONNECTION_ID,
          lastSeenAt: Date.now() - EXPIRED_AGE_MS,
        },
      ],
    })

    const tables = store.getAcceptedTables(TEST_CONNECTION_ID)
    expect(tables).toEqual([])
  })

  it('weight decays with age', () => {
    useAiFeedbackStore.setState({
      entries: [
        {
          dbName: 'db1',
          tableName: 'mid_age',
          connectionId: TEST_CONNECTION_ID,
          lastSeenAt: Date.now() - HALF_EXPIRY_MS,
        },
      ],
    })

    const tables = useAiFeedbackStore.getState().getAcceptedTables(TEST_CONNECTION_ID)
    expect(tables).toEqual([{ dbName: 'db1', tableName: 'mid_age', weight: expect.any(Number) }])
    expect(tables[0].weight).toBeGreaterThan(DECAYED_WEIGHT_MIN)
    expect(tables[0].weight).toBeLessThan(DECAYED_WEIGHT_MAX)
  })

  it('cleanup removes expired entries from state', () => {
    const freshSeenAt = Date.now()
    useAiFeedbackStore.setState({
      entries: [
        {
          dbName: 'db1',
          tableName: 'expired',
          connectionId: TEST_CONNECTION_ID,
          lastSeenAt: freshSeenAt - EXPIRED_AGE_MS,
        },
        {
          dbName: 'db1',
          tableName: 'fresh',
          connectionId: TEST_CONNECTION_ID,
          lastSeenAt: freshSeenAt,
        },
      ],
    })

    useAiFeedbackStore.getState().cleanup()
    expect(useAiFeedbackStore.getState().entries).toEqual([
      {
        dbName: 'db1',
        tableName: 'fresh',
        connectionId: TEST_CONNECTION_ID,
        lastSeenAt: freshSeenAt,
      },
    ])
  })

  it('recordAccepted updates lastSeenAt for duplicate entries', () => {
    const store = useAiFeedbackStore.getState()

    store.recordAccepted(TEST_CONNECTION_ID, [{ dbName: 'db1', tableName: 'users' }])
    const firstTimestamp = useAiFeedbackStore.getState().entries[0].lastSeenAt

    store.recordAccepted(TEST_CONNECTION_ID, [{ dbName: 'db1', tableName: 'users' }])

    const entries = useAiFeedbackStore.getState().entries
    expect(entries).toEqual([
      {
        dbName: 'db1',
        tableName: 'users',
        connectionId: TEST_CONNECTION_ID,
        lastSeenAt: expect.any(Number),
      },
    ])
    expect(entries[0].lastSeenAt).toBeGreaterThanOrEqual(firstTimestamp)
  })
})

describe('accepted entries', () => {
  const USERS = { dbName: 'shop', tableName: 'users' }

  const ORDERS = { dbName: 'shop', tableName: 'orders' }

  describe('accepted entries', () => {
    it('records tables once per connection and refreshes a repeated table', () => {
      const first = recordAcceptedTables(
        { entries: [] },
        { connectionId: TEST_CONNECTION_ID, tables: [USERS, ORDERS], seenAt: SEEN_AT }
      )
      const refreshed = recordAcceptedTables(first, {
        connectionId: TEST_CONNECTION_ID,
        tables: [USERS],
        seenAt: SEEN_AT + 1,
      })
      expect(refreshed.entries).toEqual([
        { ...USERS, connectionId: TEST_CONNECTION_ID, lastSeenAt: SEEN_AT + 1 },
        { ...ORDERS, connectionId: TEST_CONNECTION_ID, lastSeenAt: SEEN_AT },
      ])
    })

    it('keeps the same table of another connection as its own entry', () => {
      const first = recordAcceptedTables(
        { entries: [] },
        { connectionId: TEST_CONNECTION_ID, tables: [USERS], seenAt: SEEN_AT }
      )
      const second = recordAcceptedTables(first, {
        connectionId: SECOND_CONNECTION_ID,
        tables: [USERS],
        seenAt: SEEN_AT,
      })
      expect(second.entries).toEqual([
        { ...USERS, connectionId: TEST_CONNECTION_ID, lastSeenAt: SEEN_AT },
        { ...USERS, connectionId: SECOND_CONNECTION_ID, lastSeenAt: SEEN_AT },
      ])
    })

    it('drops entries once they reach the expiry age', () => {
      const state = recordAcceptedTables(
        { entries: [] },
        { connectionId: TEST_CONNECTION_ID, tables: [USERS], seenAt: SEEN_AT }
      )
      expect(dropExpiredEntries(state, SEEN_AT + EXPIRY_MS - 1).entries).toEqual([
        { ...USERS, connectionId: TEST_CONNECTION_ID, lastSeenAt: SEEN_AT },
      ])
      expect(dropExpiredEntries(state, SEEN_AT + EXPIRY_MS).entries).toEqual([])
    })

    it('weights the live tables of one connection by recency', () => {
      const { entries } = recordAcceptedTables(
        { entries: [] },
        { connectionId: TEST_CONNECTION_ID, tables: [USERS], seenAt: SEEN_AT }
      )
      expect(
        weightedAcceptedTables(entries, {
          connectionId: TEST_CONNECTION_ID,
          now: SEEN_AT + HALF_EXPIRY_MS,
        })
      ).toEqual([{ ...USERS, weight: HALF_WEIGHT }])
      expect(
        weightedAcceptedTables(entries, { connectionId: SECOND_CONNECTION_ID, now: SEEN_AT })
      ).toEqual([])
      expect(
        weightedAcceptedTables(entries, {
          connectionId: TEST_CONNECTION_ID,
          now: SEEN_AT + EXPIRY_MS,
        })
      ).toEqual([])
    })
  })
})
