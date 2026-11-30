import { vi } from 'vitest'
import { act, screen } from '@testing-library/react'
import { type UserEvent } from '@testing-library/user-event'
import { useConnectionStore } from '../../../../stores/connection-store'
import type { ActiveConnection } from '../../../../types/connection'
import { ipc } from '../../../ipc-mock'
import {
  makeActiveConnection as makeBaseActiveConnection,
  makeSavedConnection,
} from '../../../helpers/connection-test-utils'
import { pickDropdownOption } from '../../../helpers/dropdown-test-utils'
import {
  MOCK_OBJECTS,
  MOCK_PROGRESS_COMPLETED,
  MOCK_PROGRESS_RUNNING,
} from './CopyToHostDialog.fixtures'

export { MOCK_OBJECTS, MOCK_PROGRESS_COMPLETED, MOCK_PROGRESS_RUNNING }

export function makeActiveConnection(overrides: Partial<ActiveConnection> = {}): ActiveConnection {
  return makeBaseActiveConnection({
    id: 'session-source',
    profile: makeSavedConnection({ id: 'source-profile', host: 'source-host' }),
    ...overrides,
  })
}

export const defaultProps = {
  isOpen: true,
  onClose: vi.fn(),
  sourceConnectionId: 'session-source',
  sourceConnectionLabel: 'Source DB',
  sourceDatabase: 'shop',
}

export function setUpCopyToHostDialogTest(): void {
  act(() => {
    useConnectionStore.setState({
      savedConnections: [
        makeSavedConnection({ id: 'source-profile', name: 'Source DB', host: 'source-host' }),
        makeSavedConnection({ id: 'target-profile', name: 'Target DB', host: 'target-host' }),
        makeSavedConnection({
          id: 'readonly-profile',
          name: 'Readonly DB',
          host: 'readonly-host',
          readOnly: true,
        }),
      ],
      activeConnections: {
        'session-source': makeActiveConnection(),
        'session-target': makeActiveConnection({
          id: 'session-target',
          profile: makeSavedConnection({
            id: 'target-profile',
            name: 'Target DB',
            host: 'target-host',
          }),
        }),
      },
      activeTabId: 'session-source',
    })
  })

  ipc.override('list_copyable_objects', () => MOCK_OBJECTS)
  ipc.override('list_databases', () => ['target_existing', 'target_other'])
  ipc.override('start_copy_to_host', () => 'copy-job-1')
  ipc.override('get_copy_progress', () => MOCK_PROGRESS_COMPLETED)
  ipc.override('cancel_copy', () => null)
}

export async function waitForLoaded() {
  await screen.findByTestId('copy-object-tree')
}

export async function selectFromDropdown(
  _user: UserEvent,
  triggerTestId: string,
  optionValue: string
) {
  await pickDropdownOption(triggerTestId, optionValue)
}

export async function chooseTarget(
  user: UserEvent,
  connectionValue: string,
  databaseValue: string
) {
  await selectFromDropdown(user, 'copy-target-connection', connectionValue)
  await selectFromDropdown(user, 'copy-target-database', databaseValue)
}
