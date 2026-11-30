import { describe, it, expect, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CopyToHostDialog from '../../../../components/dialogs/CopyToHostDialog'
import { useConnectionStore } from '../../../../stores/connection-store'
import { expectToast, ipc } from '../../../ipc-mock'
import { makeSavedConnection } from '../../../helpers/connection-test-utils'
import { withOpenDropdown } from '../../../helpers/dropdown-test-utils'
import {
  makeActiveConnection,
  defaultProps,
  setUpCopyToHostDialogTest,
  waitForLoaded,
  selectFromDropdown,
} from './test-helpers'

beforeEach(() => {
  setUpCopyToHostDialogTest()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('CopyToHostDialog', () => {
  it('renders source fields as read-only', async () => {
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    const connectionInput = screen.getByTestId<HTMLInputElement>('copy-source-connection')
    const databaseInput = screen.getByTestId<HTMLInputElement>('copy-source-database')
    expect(connectionInput.value).toBe('Source DB')
    expect(connectionInput).toBeDisabled()
    expect(databaseInput.value).toBe('shop')
    expect(databaseInput).toBeDisabled()
  })

  it('renders the four sections', async () => {
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()
    expect(screen.getByTestId('copy-source-section')).toBeInTheDocument()
    expect(screen.getByTestId('copy-target-section')).toBeInTheDocument()
    expect(screen.getByTestId('copy-objects-section')).toBeInTheDocument()
    expect(screen.getByTestId('copy-options-section')).toBeInTheDocument()
  })

  it('defaults the target database to the source database when present on the target', async () => {
    const user = userEvent.setup()
    ipc.override('list_databases', () => ['target_existing', 'shop', 'target_other'])
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')

    await waitFor(() =>
      expect(screen.getByTestId('copy-target-database')).toHaveTextContent('shop')
    )
  })

  it('leaves the target database unset when the source name is absent on the target', async () => {
    const user = userEvent.setup()
    ipc.override('list_databases', () => ['target_existing', 'target_other'])
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')

    await waitFor(() =>
      expect(screen.getByTestId('copy-target-database')).toHaveTextContent('Select a database…')
    )
  })

  it('excludes the source host and read-only connections from the target dropdown', async () => {
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    fireEvent.click(screen.getByTestId('copy-target-connection'))
    // Options render synchronously when the dropdown opens; read them without an
    // intervening await so a spurious focus-blur cannot close the panel mid-assertion.
    expect(screen.getByTestId('copy-target-connection-option-target-profile')).toBeInTheDocument()
    // Source host and read-only host are excluded
    expect(
      screen.queryByTestId('copy-target-connection-option-source-profile')
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId('copy-target-connection-option-readonly-profile')
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('copy-target-connection'))
    await waitFor(() =>
      expect(screen.queryByTestId('copy-target-connection-option-target-profile')).toBeNull()
    )
  })

  it('loads the target databases when a target connection is chosen', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')
    expect(ipc.calls('list_databases')).toEqual([{ connectionId: 'session-target' }])

    const dbTrigger = screen.getByTestId('copy-target-database')
    await waitFor(() => {
      const isDatabaseListOpen = dbTrigger.getAttribute('aria-expanded') === 'true'
      if (!isDatabaseListOpen) {
        fireEvent.click(dbTrigger)
      }
      expect(screen.getByTestId('copy-target-database-option-target_existing')).toBeInTheDocument()
    })
  })

  it('does not call list_databases with a saved profile id when target is not open', async () => {
    const user = userEvent.setup()
    act(() => {
      useConnectionStore.setState({
        activeConnections: { 'session-source': makeActiveConnection() },
      })
    })

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')

    expect(ipc.calls('list_databases')).toEqual([])
    expect(screen.getByTestId('copy-target-database-notice')).toHaveTextContent(
      'Open this target connection first'
    )
    await withOpenDropdown('copy-target-database', () => {
      expect(screen.getByTestId('copy-target-database-option-__new__')).toBeInTheDocument()
    })
  })

  it('normalizes source-host filtering with trim and lowercase', async () => {
    act(() => {
      useConnectionStore.setState({
        savedConnections: [
          makeSavedConnection({ id: 'source-profile', name: 'Source DB', host: 'source-host' }),
          makeSavedConnection({ id: 'same-profile', name: 'Same DB', host: ' SOURCE-HOST ' }),
          makeSavedConnection({ id: 'target-profile', name: 'Target DB', host: 'target-host' }),
        ],
        activeConnections: {
          'session-source': makeActiveConnection({
            profile: makeSavedConnection({ id: 'source-profile', host: ' source-host ' }),
          }),
        },
      })
    })

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await withOpenDropdown('copy-target-connection', () => {
      expect(
        screen.queryByTestId('copy-target-connection-option-same-profile')
      ).not.toBeInTheDocument()
      expect(screen.getByTestId('copy-target-connection-option-target-profile')).toBeInTheDocument()
    })
  })

  it('shows an error toast when target databases fail to load', async () => {
    const user = userEvent.setup()
    ipc.override('list_databases', () => {
      throw new Error('Target unavailable')
    })

    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')

    await expectToast('error', 'Failed to load target databases')
    await withOpenDropdown('copy-target-database', () => {
      expect(screen.getByTestId('copy-target-database-option-__new__')).toBeInTheDocument()
      expect(
        screen.queryByTestId('copy-target-database-option-target_existing')
      ).not.toBeInTheDocument()
    })
  })

  it('reveals a new-database name input when the sentinel is chosen and hides it otherwise', async () => {
    const user = userEvent.setup()
    render(<CopyToHostDialog {...defaultProps} />)
    await waitForLoaded()

    await selectFromDropdown(user, 'copy-target-connection', 'target-profile')
    await waitFor(() => expect(screen.getByTestId('copy-target-database')).not.toBeDisabled())

    await selectFromDropdown(user, 'copy-target-database', '__new__')
    expect(await screen.findByTestId('copy-new-database-name')).toBeInTheDocument()

    // Selecting an existing DB hides the new-name field
    await selectFromDropdown(user, 'copy-target-database', 'target_existing')
    await waitFor(() =>
      expect(screen.queryByTestId('copy-new-database-name')).not.toBeInTheDocument()
    )
  })
})
