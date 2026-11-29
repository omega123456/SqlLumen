import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useDatabaseEncoding } from '../../hooks/useDatabaseEncoding'
import { ipc } from '../ipc-mock'
import { TEST_CONNECTION_ID } from '../helpers/test-constants'

const CHARSETS = [
  {
    charset: 'utf8mb4',
    description: 'UTF-8 Unicode',
    defaultCollation: 'utf8mb4_general_ci',
    maxLength: 4,
  },
  {
    charset: 'latin1',
    description: 'Latin 1',
    defaultCollation: 'latin1_swedish_ci',
    maxLength: 1,
  },
]

const COLLATIONS = [
  { name: 'utf8mb4_general_ci', charset: 'utf8mb4', isDefault: true },
  { name: 'utf8mb4_unicode_ci', charset: 'utf8mb4', isDefault: false },
  { name: 'latin1_swedish_ci', charset: 'latin1', isDefault: true },
  { name: 'latin1_bin', charset: 'latin1', isDefault: false },
]

beforeEach(() => {
  vi.clearAllMocks()
  ipc.override('list_charsets', () => CHARSETS)
  ipc.override('list_collations', () => COLLATIONS)
})

describe('useDatabaseEncoding', () => {
  it('fetches charsets and collations when isOpen is true', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(ipc.calls('list_charsets')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    expect(ipc.calls('list_collations')).toEqual([{ connectionId: TEST_CONNECTION_ID }])
    expect(result.current.charsets).toEqual(CHARSETS)
    expect(result.current.collations).toEqual(COLLATIONS)
  })

  it('does not fetch when isOpen is false', () => {
    renderHook(() => useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: false }))

    expect(ipc.calls('list_charsets')).toEqual([])
    expect(ipc.calls('list_collations')).toEqual([])
  })

  it('starts with isLoading true when open', () => {
    ipc.override('list_charsets', () => new Promise(() => {}))
    ipc.override('list_collations', () => new Promise(() => {}))

    const { result } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    expect(result.current.isLoading).toBe(true)
  })

  it('sets error when fetch fails', async () => {
    ipc.override('list_charsets', () => {
      throw new Error('Connection lost')
    })

    const { result } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.error).toBe('Connection lost')
  })

  it('uses initialCharset and initialCollation values', () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({
        connectionId: TEST_CONNECTION_ID,
        isOpen: false,
        initialCharset: 'utf8mb4',
        initialCollation: 'utf8mb4_general_ci',
      })
    )

    expect(result.current.charset).toBe('utf8mb4')
    expect(result.current.collation).toBe('utf8mb4_general_ci')
  })

  it('filters collations by selected charset', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({
        connectionId: TEST_CONNECTION_ID,
        isOpen: true,
        initialCharset: 'utf8mb4',
      })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    expect(result.current.filteredCollations).toEqual([COLLATIONS[0], COLLATIONS[1]])
  })

  it('returns all collations when no charset is selected', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    // No charset set => filteredCollations returns all
    expect(result.current.filteredCollations).toEqual(COLLATIONS)
  })

  it('setCharset updates charset and resets collation to default', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.setCharset('latin1')
    })

    expect(result.current.charset).toBe('latin1')
    expect(result.current.collation).toBe('latin1_swedish_ci')
  })

  it('setCharset with empty string clears both charset and collation', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({
        connectionId: TEST_CONNECTION_ID,
        isOpen: true,
        initialCharset: 'utf8mb4',
        initialCollation: 'utf8mb4_general_ci',
      })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.setCharset('')
    })

    expect(result.current.charset).toBe('')
    expect(result.current.collation).toBe('')
  })

  it('setCollation updates collation directly', async () => {
    const { result } = renderHook(() =>
      useDatabaseEncoding({
        connectionId: TEST_CONNECTION_ID,
        isOpen: true,
        initialCharset: 'utf8mb4',
        initialCollation: 'utf8mb4_general_ci',
      })
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    act(() => {
      result.current.setCollation('utf8mb4_unicode_ci')
    })

    expect(result.current.collation).toBe('utf8mb4_unicode_ci')
  })

  it('applies initialCharset/initialCollation when they change', async () => {
    const { result, rerender } = renderHook<
      ReturnType<typeof useDatabaseEncoding>,
      { charset?: string; collation?: string }
    >(
      ({ charset, collation }) =>
        useDatabaseEncoding({
          connectionId: TEST_CONNECTION_ID,
          isOpen: true,
          initialCharset: charset,
          initialCollation: collation,
        }),
      {
        initialProps: { charset: undefined, collation: undefined },
      }
    )

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false)
    })

    // Initially no charset/collation
    expect(result.current.charset).toBe('')
    expect(result.current.collation).toBe('')

    // Simulate setting initial values (like AlterDatabaseDialog does after fetching details)
    rerender({ charset: 'utf8mb4', collation: 'utf8mb4_unicode_ci' })

    expect(result.current.charset).toBe('utf8mb4')
    expect(result.current.collation).toBe('utf8mb4_unicode_ci')
  })

  it('cancels fetch when unmounted during load', async () => {
    // Use a delayed mock that we can control
    let resolveCharsets: ((value: typeof CHARSETS) => void) | undefined
    ipc.override(
      'list_charsets',
      () =>
        new Promise((resolve) => {
          resolveCharsets = resolve
        })
    )

    const { unmount } = renderHook(() =>
      useDatabaseEncoding({ connectionId: TEST_CONNECTION_ID, isOpen: true })
    )

    // Unmount before the fetch resolves
    unmount()

    // Resolve after unmount — should not throw
    if (resolveCharsets) resolveCharsets(CHARSETS)

    // No assertion needed — just ensuring no errors/warnings from state updates after unmount
  })
})
