import { describe, it, expect } from 'vitest'
import {
  resolveFavoriteSql,
  buildFavoriteDraft,
} from '../../../components/query-editor/save-favorite-utils'
import { TEST_CONNECTION_ID } from '../../helpers/test-constants'
import {
  CURSOR_AT_DOCUMENT_START,
  CURSOR_INSIDE_SECOND_STATEMENT,
} from './save-favorite-utils.fixtures'

describe('resolveFavoriteSql', () => {
  it('returns the trimmed selection when a selection exists', () => {
    const full = 'SELECT 1;\nSELECT 2;'
    expect(resolveFavoriteSql(full, '  SELECT 2;  ', CURSOR_AT_DOCUMENT_START)).toBe('SELECT 2;')
  })

  it('falls back to the statement under the cursor when nothing is selected', () => {
    const full = 'SELECT 1;\nSELECT 2;'
    expect(resolveFavoriteSql(full, '', CURSOR_INSIDE_SECOND_STATEMENT)).toBe('SELECT 2')
  })

  it('falls back to the whole document when there is no cursor', () => {
    const full = 'SELECT 1;'
    expect(resolveFavoriteSql(full, '', null)).toBe('SELECT 1;')
  })

  it('falls back to the whole document when no statement is found at the cursor', () => {
    const full = '   '
    expect(resolveFavoriteSql(full, '', CURSOR_AT_DOCUMENT_START)).toBe('')
  })
})

describe('buildFavoriteDraft', () => {
  it('builds a blank create-mode entry with the given SQL and connection', () => {
    const draft = buildFavoriteDraft('SELECT 1', TEST_CONNECTION_ID)
    expect(draft).toEqual({
      id: 0,
      name: '',
      sqlText: 'SELECT 1',
      description: null,
      category: null,
      connectionId: TEST_CONNECTION_ID,
      createdAt: '',
      updatedAt: '',
    })
  })
})
