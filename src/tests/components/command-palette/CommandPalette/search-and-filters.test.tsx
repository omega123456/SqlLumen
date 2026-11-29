import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from '../../../../components/command-palette/CommandPalette'
import { useCommandPaletteStore } from '../../../../stores/command-palette-store'
import { useCommandPaletteRecentsStore } from '../../../../stores/command-palette-recents-store'
import {
  EMPTY_ANALYTICS_SNAPSHOT,
  MULTI_DB_USERS_SNAPSHOT,
  SINGLE_DB_USERS_SNAPSHOT,
  USERS_OBJECTS_SNAPSHOT,
} from './CommandPalette.fixtures'
import {
  activateColumnFromPaletteMock,
  activateObjectFromPaletteMock,
  advanceSearchDebounce,
  MAX_NAVIGATION_ATTEMPTS,
  resetCommandPaletteTestState,
  seedOrdersConnection,
  seedPaletteConnection,
} from './test-helpers'

describe('CommandPalette search and filters', () => {
  beforeEach(() => {
    resetCommandPaletteTestState()
  })

  it('searches cached objects and activates the active result on Enter', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedPaletteConnection(USERS_OBJECTS_SNAPSHOT)
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, 'user')
    await advanceSearchDebounce()

    expect(await screen.findByTestId('command-palette-results')).toBeInTheDocument()
    expect(
      screen
        .getAllByRole('option')
        .some((option) => option.textContent?.includes('usersTable · analytics'))
    ).toBe(true)

    for (let attempt = 0; attempt < MAX_NAVIGATION_ATTEMPTS; attempt += 1) {
      const activeRow = screen
        .getAllByRole('option')
        .find((option) => option.getAttribute('data-active') === 'true')
      if (activeRow?.textContent?.trim().startsWith('usersTable · analytics')) {
        break
      }
      await user.keyboard('{ArrowDown}')
    }

    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(activateObjectFromPaletteMock).toHaveBeenCalledWith({
        connectionId: 'session-1',
        database: 'analytics',
        objectType: 'table',
        name: 'users',
      })
    })

    expect(useCommandPaletteRecentsStore.getState().getRecents('profile-1')[0]).toMatchObject({
      database: 'analytics',
      objectType: 'table',
      name: 'users',
    })
    expect(useCommandPaletteStore.getState().isOpen).toBe(false)
  })

  it('scopes a table result to columns with Tab and activates a column without a recent', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedOrdersConnection()
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, 'orders')
    await advanceSearchDebounce()
    const footer = screen.getByTestId('command-palette-footer')
    expect(footer).toHaveTextContent('↑↓MoveEnterOpenTabColumnsEscClose')
    await user.keyboard('{Tab}')

    expect(screen.getByTestId('command-palette-pill-database')).toHaveTextContent('analytics')
    expect(screen.getByTestId('command-palette-pill-table')).toHaveTextContent('orders')
    const columnRow = screen.getByRole('option', { name: /shipping_amount/ })
    expect(columnRow).toHaveTextContent('DECIMAL(12,2)')
    expect(footer).toHaveTextContent('↑↓MoveEnterOpenEscClose')

    await user.keyboard('{Backspace}')
    expect(screen.queryByTestId('command-palette-pill-table')).not.toBeInTheDocument()
    expect(screen.getByTestId('command-palette-pill-database')).toBeInTheDocument()

    await user.type(input, 'orders')
    await advanceSearchDebounce()
    await user.keyboard('{Tab}')
    await user.type(input, 'ship')
    await advanceSearchDebounce()
    await user.keyboard('{Enter}')

    expect(activateColumnFromPaletteMock).toHaveBeenCalledWith({
      connectionId: 'session-1',
      database: 'analytics',
      table: 'orders',
      columnName: 'shipping_amount',
    })
    expect(useCommandPaletteRecentsStore.getState().getRecents('profile-1')).toEqual([])
  })

  it('creates pills from inline slash commands and removes the rightmost pill on backspace', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedPaletteConnection(MULTI_DB_USERS_SNAPSHOT)
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, '/table /analytics users')
    await advanceSearchDebounce()

    expect(screen.getByTestId('command-palette-pill-type')).toHaveTextContent('Tables')
    expect(screen.getByTestId('command-palette-pill-database')).toHaveTextContent('analytics')
    expect(screen.getByText('users')).toBeInTheDocument()
    expect(screen.queryByText('app_main')).not.toBeInTheDocument()

    await user.clear(input)
    await user.keyboard('{Backspace}')

    expect(screen.queryByTestId('command-palette-pill-database')).not.toBeInTheDocument()
    expect(screen.getByTestId('command-palette-pill-type')).toBeInTheDocument()
  })

  it('removes pills one at a time on Escape before closing', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedPaletteConnection(SINGLE_DB_USERS_SNAPSHOT)
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, '/table /analytics ')
    await advanceSearchDebounce()

    expect(screen.getByTestId('command-palette-pill-type')).toBeInTheDocument()
    expect(screen.getByTestId('command-palette-pill-database')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('command-palette-pill-database')).not.toBeInTheDocument()
    expect(screen.getByTestId('command-palette-pill-type')).toBeInTheDocument()
    expect(useCommandPaletteStore.getState().isOpen).toBe(true)

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('command-palette-pill-type')).not.toBeInTheDocument()
    expect(useCommandPaletteStore.getState().isOpen).toBe(true)

    await user.keyboard('{Escape}')
    expect(useCommandPaletteStore.getState().isOpen).toBe(false)
  })

  it('shows the slash dropdown and applies a selected database pill', async () => {
    const user = userEvent.setup()
    seedPaletteConnection(EMPTY_ANALYTICS_SNAPSHOT)
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, '/')

    expect(await screen.findByTestId('command-palette-slash-dropdown')).toBeInTheDocument()

    await user.click(screen.getByRole('option', { name: /analytics/i }))

    expect(screen.getByTestId('command-palette-pill-database')).toHaveTextContent('analytics')
    expect(screen.queryByTestId('command-palette-slash-dropdown')).not.toBeInTheDocument()
  })

  it('applies the highlighted database pill on Enter from the filtered slash dropdown', async () => {
    vi.useFakeTimers()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    seedPaletteConnection(MULTI_DB_USERS_SNAPSHOT)
    useCommandPaletteStore.setState({ isOpen: true })

    render(<CommandPalette />)

    const input = await screen.findByTestId('command-palette-input')
    await user.type(input, '/analyt')

    expect(await screen.findByTestId('command-palette-slash-dropdown')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /analytics/i })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /app_main/i })).not.toBeInTheDocument()

    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Enter}')

    expect(screen.getByTestId('command-palette-pill-database')).toHaveTextContent('analytics')
    expect(screen.queryByTestId('command-palette-pill-type')).not.toBeInTheDocument()

    await user.type(input, 'users')
    await advanceSearchDebounce()

    const results = await screen.findByTestId('command-palette-results')
    expect(results).toBeInTheDocument()
    const optionTexts = screen.getAllByRole('option').map((option) => option.textContent ?? '')
    expect(optionTexts.some((text) => text.includes('usersTable · analytics'))).toBe(true)
    expect(optionTexts.some((text) => text.includes('app_main'))).toBe(false)
  })
})
