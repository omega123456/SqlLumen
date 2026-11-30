import { describe, expect, it } from 'vitest'
import {
  boardStateOf,
  buildBoardSections,
  hostLabel,
  isProfileOpen,
  openSessionOf,
  savedServersLabel,
  visibleConnectionCount,
} from '../../../../components/connections-page/board/board-model'
import type { ConnectionGroup, SavedConnection } from '../../../../types/connection'
import { makeActiveConnection, makeSavedConnection } from '../../../helpers/connection-test-utils'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'

const SEARCH = { kind: 'search', query: '' } as const
const READY = { status: 'ready' } as const
const GROUP_ASSIGNMENT_STRIDE = 2
const RECENT_HISTORY_COUNT = 5
const AT_RECENT_THRESHOLD_COUNT = 6
const ABOVE_RECENT_THRESHOLD_COUNT = 7
const SAMPLE_BOARD_SERVER_COUNT = 2
const DEFAULT_MYSQL_PORT = 3306
const CUSTOM_MYSQL_PORT = 3307

function group(id: string, name: string, sortOrder: number): ConnectionGroup {
  return { id: id, name: name, parentId: null, sortOrder: sortOrder, createdAt: '', color: null }
}

function profiles(count: number): SavedConnection[] {
  return Array.from({ length: count }, (_, index) =>
    makeSavedConnection({
      id: `c${index}`,
      name: `Server ${index}`,
      groupId: index % GROUP_ASSIGNMENT_STRIDE === 0 ? 'prod' : null,
      lastConnectedAt: index < RECENT_HISTORY_COUNT ? `2026-06-0${index + 1}T00:00:00Z` : null,
    })
  )
}

describe('boardStateOf', () => {
  it('picks loading, failure, URL, empty, no-match or sections', () => {
    const inputs = {
      load: READY,
      composer: SEARCH,
      savedCount: SAMPLE_BOARD_SERVER_COUNT,
      visibleCount: SAMPLE_BOARD_SERVER_COUNT,
    }
    expect(boardStateOf({ ...inputs, load: { status: 'idle' } })).toBe('loading')
    expect(boardStateOf({ ...inputs, load: { status: 'failed', message: 'x' } })).toBe('failed')
    expect(boardStateOf({ ...inputs, composer: { kind: 'rejected', reason: 'x' } })).toBe('url')
    expect(boardStateOf({ ...inputs, savedCount: 0 })).toBe('empty')
    expect(boardStateOf({ ...inputs, visibleCount: 0 })).toBe('no-match')
    expect(boardStateOf(inputs)).toBe('sections')
  })
})

describe('buildBoardSections', () => {
  const groups = [group('prod', 'Production', 0), group('empty', 'Empty', 1)]

  it('puts the four most recent first when more than six servers are saved', () => {
    const sections = buildBoardSections({
      savedConnections: profiles(ABOVE_RECENT_THRESHOLD_COUNT),
      connectionGroups: groups,
      query: '',
    })
    expect(sections.map((section) => section.title)).toEqual([
      'Recent',
      'Production',
      'Empty',
      'Ungrouped',
    ])
    expect(sections[0].connections.map((connection) => connection.id)).toEqual([
      'c4',
      'c3',
      'c2',
      'c1',
    ])
    expect(visibleConnectionCount(sections)).toBe(ABOVE_RECENT_THRESHOLD_COUNT)
  })

  it('drops Recent while filtering, at six or fewer servers, and before any connect', () => {
    const filtered = buildBoardSections({
      savedConnections: profiles(ABOVE_RECENT_THRESHOLD_COUNT),
      connectionGroups: groups,
      query: 'server 1',
    })
    expect(filtered.map((section) => section.key)).toEqual(['ungrouped'])
    const few = buildBoardSections({
      savedConnections: profiles(AT_RECENT_THRESHOLD_COUNT),
      connectionGroups: [],
      query: '',
    })
    expect(few.map((section) => section.kind)).toEqual(['ungrouped'])
    const neverConnected = profiles(ABOVE_RECENT_THRESHOLD_COUNT).map((profile) => ({
      ...profile,
      lastConnectedAt: null,
    }))
    const withoutHistory = buildBoardSections({
      savedConnections: neverConnected,
      connectionGroups: [],
      query: '',
    })
    expect(withoutHistory.map((section) => section.kind)).not.toContain('recent')
  })
})

describe('labels and lookups', () => {
  it('shows the port only when it is not the default, and counts servers', () => {
    expect(hostLabel(makeSavedConnection({ host: 'db', port: DEFAULT_MYSQL_PORT }))).toBe('db')
    expect(hostLabel(makeSavedConnection({ host: 'db', port: CUSTOM_MYSQL_PORT }))).toBe('db:3307')
    expect(savedServersLabel(1)).toBe('1 saved server')
    expect(savedServersLabel(AT_RECENT_THRESHOLD_COUNT)).toBe('6 saved servers')
  })

  it('finds the session already open for a profile', () => {
    const active = { 'sess-9': makeActiveConnection({ id: 'sess-9' }) }
    expect(openSessionOf(active, TEST_CONNECTION_ID)).toBe('sess-9')
    expect(isProfileOpen(active, 'other')).toBe(false)
  })
})
