import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import {
  createFavorite,
  listFavorites,
  updateFavorite,
  deleteFavorite,
} from '../../lib/favorites-commands'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

beforeEach(() => {
  vi.clearAllMocks()
  ipc.override('create_favorite', () => 1)
  ipc.override('list_favorites', () => [])
  ipc.override('update_favorite', () => true)
  ipc.override('delete_favorite', () => true)
})

describe('createFavorite', () => {
  it('calls invoke with correct input', async () => {
    const input = {
      connectionId: TEST_CONNECTION_ID,
      name: 'My query',
      sqlText: 'SELECT 1',
      description: 'test description',
      category: 'test',
    }

    const result = await createFavorite(input)
    expect(result).toBe(1)
    expect(ipc.calls('create_favorite')).toEqual([{ input }])
  })
})

describe('listFavorites', () => {
  it('calls invoke with correct connectionId', async () => {
    const mockResponse = [
      {
        id: 1,
        name: 'Test',
        sqlText: 'SELECT 1',
        description: null,
        category: null,
        connectionId: TEST_CONNECTION_ID,
        createdAt: '2025-01-01T00:00:00Z',
        updatedAt: '2025-01-01T00:00:00Z',
      },
    ]

    ipc.override('list_favorites', () => mockResponse)

    const result = await listFavorites(TEST_CONNECTION_ID)
    expect(result).toEqual(mockResponse)
    expect(ipc.calls('list_favorites')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
  })
})

describe('updateFavorite', () => {
  it('calls invoke with correct id and input', async () => {
    const input = {
      name: 'Updated',
      sqlText: 'SELECT 2',
      description: null,
      category: null,
    }

    const result = await updateFavorite(1, input)
    expect(result).toBe(true)
    expect(ipc.payloads('update_favorite')).toEqual([{ id: 1, input: input }])
  })
})

describe('deleteFavorite', () => {
  it('calls invoke with correct id', async () => {
    const result = await deleteFavorite(1)
    expect(result).toBe(true)
    expect(ipc.calls('delete_favorite')).toEqual([{ id: 1 }])
  })
})
