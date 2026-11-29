import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TablePropertiesEditor } from '../../../components/table-designer/TablePropertiesEditor'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import { ipc } from '../../ipc-mock'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const AUTO_INCREMENT_START = 42

/** Charset/collation effects resolve after mount; wait so React state updates stay inside `waitFor`/`act`. */
async function waitForTablePropertiesEditorEffects() {
  await waitFor(() => {
    expect(ipc.calls('list_charsets')).toContainEqual({ connectionId: TEST_CONNECTION_ID })
  })
  await waitFor(() => {
    expect(ipc.calls('list_collations')).toContainEqual({ connectionId: TEST_CONNECTION_ID })
  })
  await waitFor(() => {
    expect(screen.getByTestId('table-properties-collation')).toHaveTextContent('utf8mb4_unicode_ci')
  })
}

function makeTabState(overrides: Partial<TableDesignerTabState> = {}): TableDesignerTabState {
  return {
    connectionId: TEST_CONNECTION_ID,
    databaseName: 'app_db',
    objectName: 'users',
    mode: 'alter',
    originalSchema: null,
    currentSchema: {
      tableName: 'users',
      columns: [],
      indexes: [],
      foreignKeys: [],
      properties: {
        engine: 'InnoDB',
        charset: 'utf8mb4',
        collation: 'utf8mb4_unicode_ci',
        autoIncrement: null,
        rowFormat: 'DEFAULT',
        comment: '',
      },
    },
    isDirty: false,
    isLoading: false,
    loadError: null,
    ddl: '',
    ddlWarnings: [],
    isDdlLoading: false,
    ddlError: null,
    validationErrors: {},
    pendingNavigationAction: null,
    selectedSubTab: 'properties',
    ...overrides,
  }
}

function seedStore(overrides: Partial<TableDesignerTabState> = {}) {
  useTableDesignerStore.setState({
    tabs: {
      [TEST_TAB_ID]: makeTabState(overrides),
    },
  })
}

describe('TablePropertiesEditor', () => {
  beforeEach(() => {
    useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
    useTableDesignerStore.setState({ tabs: {} })
    ipc.override('list_charsets', () => [
      {
        charset: 'utf8mb4',
        description: 'UTF-8 Unicode',
        defaultCollation: 'utf8mb4_unicode_ci',
        maxLength: 4,
      },
      {
        charset: 'latin1',
        description: 'cp1252 West European',
        defaultCollation: 'latin1_swedish_ci',
        maxLength: 1,
      },
    ])

    ipc.override('list_collations', () => [
      { name: 'utf8mb4_unicode_ci', charset: 'utf8mb4', isDefault: true },
      { name: 'utf8mb4_general_ci', charset: 'utf8mb4', isDefault: false },
      { name: 'latin1_swedish_ci', charset: 'latin1', isDefault: true },
    ])
  })

  it('renders engine dropdown with InnoDB selected by default', async () => {
    seedStore()
    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    expect(screen.getByTestId('table-properties-engine')).toHaveTextContent('InnoDB')
  })

  it('engine dropdown change calls store.updateProperties', async () => {
    const user = userEvent.setup()
    seedStore()
    const updatePropertiesSpy = vi.spyOn(useTableDesignerStore.getState(), 'updateProperties')

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    await user.click(screen.getByTestId('table-properties-engine'))
    await user.click(screen.getByRole('option', { name: 'MyISAM' }))

    expect(updatePropertiesSpy).toHaveBeenCalledWith(TEST_TAB_ID, 'engine', 'MyISAM')
  })

  it('comment textarea change calls store.updateProperties', async () => {
    const user = userEvent.setup()
    seedStore()
    const updatePropertiesSpy = vi.spyOn(useTableDesignerStore.getState(), 'updateProperties')

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    await user.type(screen.getByTestId('table-properties-comment'), 'User accounts table')

    expect(updatePropertiesSpy).toHaveBeenLastCalledWith(
      TEST_TAB_ID,
      'comment',
      'User accounts table'
    )
  })

  it('charset dropdown loads from mocked listCharsets', async () => {
    const user = userEvent.setup()
    seedStore()

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()

    await user.click(screen.getByTestId('table-properties-charset'))
    expect(screen.getByRole('option', { name: 'utf8mb4' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'latin1' })).toBeInTheDocument()
  })

  it('collation dropdown loads from mocked listCollations filtered by charset', async () => {
    const user = userEvent.setup()
    seedStore()

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    const collationTrigger = screen.getByTestId('table-properties-collation')

    expect(collationTrigger).toHaveTextContent('utf8mb4_unicode_ci')

    await user.click(collationTrigger)
    expect(screen.getByRole('option', { name: 'utf8mb4_unicode_ci' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'utf8mb4_general_ci' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'latin1_swedish_ci' })).not.toBeInTheDocument()
  })

  it('collation dropdown reloads when charset changes', async () => {
    const user = userEvent.setup()
    seedStore()

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    await user.click(screen.getByTestId('table-properties-charset'))
    await user.click(screen.getByRole('option', { name: 'latin1' }))

    await waitFor(() => {
      expect(ipc.calls('list_collations')).toEqual([
        { connectionId: TEST_CONNECTION_ID },
        { connectionId: TEST_CONNECTION_ID },
        { connectionId: TEST_CONNECTION_ID },
      ])
    })

    const collationSelect = screen.getByTestId('table-properties-collation')
    await waitFor(() => {
      expect(collationSelect).toHaveTextContent('latin1_swedish_ci')
    })
    expect(collationSelect).toHaveTextContent('latin1_swedish_ci')
    expect(collationSelect).not.toHaveTextContent('utf8mb4_general_ci')
  })

  it('auto increment input calls store.updateProperties', async () => {
    seedStore()
    const updatePropertiesSpy = vi.spyOn(useTableDesignerStore.getState(), 'updateProperties')

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    const input = screen.getByTestId('table-properties-auto-increment')
    fireEvent.change(input, { target: { value: String(AUTO_INCREMENT_START) } })

    expect(updatePropertiesSpy).toHaveBeenLastCalledWith(
      TEST_TAB_ID,
      'autoIncrement',
      AUTO_INCREMENT_START
    )
  })

  it('row format dropdown calls store.updateProperties', async () => {
    const user = userEvent.setup()
    seedStore()
    const updatePropertiesSpy = vi.spyOn(useTableDesignerStore.getState(), 'updateProperties')

    render(
      <TablePropertiesEditor
        tabId={TEST_TAB_ID}
        connectionId={TEST_CONNECTION_ID}
        databaseName="app_db"
      />
    )

    await waitForTablePropertiesEditorEffects()
    await user.click(screen.getByTestId('table-properties-row-format'))
    await user.click(screen.getByRole('option', { name: 'COMPACT' }))

    expect(updatePropertiesSpy).toHaveBeenCalledWith(TEST_TAB_ID, 'rowFormat', 'COMPACT')
  })
})
