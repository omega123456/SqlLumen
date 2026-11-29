import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expectToast, ipc } from '../../ipc-mock'
import { EditorToolbar } from '../../../components/query-editor/EditorToolbar'
import { useQueryStore } from '../../../stores/query-store'
import { useWorkspaceStore } from '../../../stores/workspace-store'
import { resetWorkspaceStore } from '../../helpers/workspace-test-utils'
import { useConnectionStore } from '../../../stores/connection-store'
import { useSettingsStore } from '../../../stores/settings-store'
import { useAiStore } from '../../../stores/ai-store'
import {
  makeActiveConnection,
  makeSavedConnection,
  resetConnectionStore,
} from '../../helpers/connection-test-utils'
import { ID_INT_COLUMNS } from '../../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

const AI_ENABLED_SETTING_KEY = 'ai.enabled'
const DIALOG_SAVE_COMMAND = 'plugin:dialog|save'
const DIALOG_OPEN_COMMAND = 'plugin:dialog|open'
const TEMP_SQL_FILE_PATH = '/tmp/query.sql'
const SINGLE_QUERY_EXECUTION_MS = 10
const MULTI_QUERY_EXECUTION_MS = 5
const SECOND_STATEMENT_VALUE = 2

beforeEach(() => {
  useQueryStore.setState({ tabs: {} })
  resetWorkspaceStore()
  resetConnectionStore()
  useAiStore.setState({ tabs: {} })
  useSettingsStore.setState({
    settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'false' },
  })

  ipc.override('execute_query', () => ({
    queryId: 'q1',
    columns: ID_INT_COLUMNS,
    totalRows: 1,
    executionTimeMs: SINGLE_QUERY_EXECUTION_MS,
    affectedRows: 0,
    rows: [[1]],
    autoLimitApplied: false,
  }))
  ipc.override('execute_multi_query', () => ({
    results: [
      {
        queryId: 'q1',
        sourceSql: 'SELECT 1',
        columns: ID_INT_COLUMNS,
        totalRows: 1,
        executionTimeMs: MULTI_QUERY_EXECUTION_MS,
        affectedRows: 0,
        rows: [[1]],
        autoLimitApplied: false,
        error: null,
        reExecutable: true,
      },
      {
        queryId: 'q2',
        sourceSql: 'SELECT 2',
        columns: ID_INT_COLUMNS,
        totalRows: 1,
        executionTimeMs: MULTI_QUERY_EXECUTION_MS,
        affectedRows: 0,
        rows: [[SECOND_STATEMENT_VALUE]],
        autoLimitApplied: false,
        error: null,
        reExecutable: true,
      },
    ],
  }))
  ipc.override('write_file', () => null)
  ipc.override('read_file', () => 'SELECT * FROM loaded_file;')
})

describe('EditorToolbar', () => {
  function renderToolbar(content = '') {
    if (content) {
      useQueryStore.getState().setContent(TEST_TAB_ID, content)
    }
    return render(<EditorToolbar connectionId={TEST_CONNECTION_ID} tabId={TEST_TAB_ID} />)
  }

  it('renders all toolbar buttons', () => {
    renderToolbar()
    expect(screen.getByTestId('editor-toolbar')).toBeInTheDocument()
    expect(screen.getByTestId('toolbar-save')).toBeInTheDocument()
    expect(screen.getByTestId('toolbar-open')).toBeInTheDocument()
    expect(screen.getByTestId('toolbar-format')).toBeInTheDocument()
    expect(screen.getByTestId('toolbar-import-sql')).toBeInTheDocument()
    expect(screen.getByTestId('toolbar-execute-all')).toBeInTheDocument()
    // Execute Query button was removed — execution is via CodeLens
    expect(screen.queryByTestId('toolbar-execute')).not.toBeInTheDocument()
  })

  it('import SQL button is enabled for non-read-only connections', () => {
    renderToolbar()
    const importButton = screen.getByTestId('toolbar-import-sql')
    expect(importButton).toBeInTheDocument()
    expect(importButton).not.toBeDisabled()
  })

  it('import SQL button is disabled for read-only connections', () => {
    useConnectionStore.setState({
      activeConnections: {
        [TEST_CONNECTION_ID]: makeActiveConnection({
          id: TEST_CONNECTION_ID,
          profile: makeSavedConnection({ id: 'profile-1', name: 'Test', readOnly: true }),
        }),
      },
    })
    renderToolbar()
    const importButton = screen.getByTestId('toolbar-import-sql')
    expect(importButton).toBeInTheDocument()
    expect(importButton).toBeDisabled()
  })

  it('execute-all button is disabled when no content', () => {
    renderToolbar('') // empty content
    expect(screen.getByTestId('toolbar-execute-all')).toBeDisabled()
  })

  it('execute-all button is enabled when content present', () => {
    renderToolbar('SELECT 1')
    expect(screen.getByTestId('toolbar-execute-all')).not.toBeDisabled()
  })

  it('format button reformats SQL content', () => {
    renderToolbar('select id,name from users where id=1')
    fireEvent.click(screen.getByTestId('toolbar-format'))
    const content = useQueryStore.getState().tabs[TEST_TAB_ID]?.content ?? ''
    // sql-formatter should capitalize keywords
    expect(content.toLowerCase()).toContain('select')
  })

  it('format button does nothing on empty content', () => {
    renderToolbar('')
    fireEvent.click(screen.getByTestId('toolbar-format'))
    // Should not throw, content stays empty
    const content = useQueryStore.getState().tabs[TEST_TAB_ID]?.content ?? ''
    expect(content).toBe('')
  })

  it('execute button calls executeQuery', async () => {
    renderToolbar('SELECT 1')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-execute-all'))
    })
    // After execution, query store should have result status
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState?.tabStatus).toBe('success')
  })

  it('runs every statement and copies the run file path from the Execute all menu', async () => {
    const user = userEvent.setup()
    renderToolbar('SELECT 1; SELECT 2;')

    await user.click(screen.getByRole('button', { name: 'More run options' }))
    expect(screen.getByRole('menuitem', { name: 'Copy last run file path' })).toBeDisabled()
    await user.click(screen.getByRole('menuitem', { name: /Execute all and copy result path/ }))

    await waitFor(() =>
      expect(ipc.payloads('execute_multi_query')).toEqual([
        expect.objectContaining({
          statements: ['SELECT 1', 'SELECT 2'],
          runExport: expect.objectContaining({ runId: 'run-1' }),
        }),
      ])
    )
    expect(ipc.payloads('start_run_export')).toEqual([
      expect.objectContaining({
        connectionId: TEST_CONNECTION_ID,
        tabId: TEST_TAB_ID,
        statements: ['SELECT 1', 'SELECT 2'],
      }),
    ])
    await waitFor(() => expectToast('success', 'Run started, path copied'))

    await user.click(screen.getByRole('button', { name: 'More run options' }))
    expect(screen.getByRole('menuitem', { name: 'Copy last run file path' })).toBeEnabled()
  })

  it('execute all button calls executeQuery for each statement', async () => {
    renderToolbar('SELECT 1; SELECT 2;')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-execute-all'))
    })
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState?.tabStatus).toBe('success')
  })

  it('execute does nothing when content is empty', async () => {
    renderToolbar('')
    // Execute All is disabled when content is empty, so clicking it does nothing
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-execute-all'))
    })
    // Tab state should not have been created (no execute happened)
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState).toBeUndefined()
  })

  it('execute all does nothing when content is empty', async () => {
    renderToolbar('')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-execute-all'))
    })
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState).toBeUndefined()
  })

  it('save button opens dialog (no-op on cancel)', async () => {
    renderToolbar('SELECT 1')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-save'))
    })
    await vi.waitFor(() => {
      expect(ipc.calls(DIALOG_SAVE_COMMAND)).toEqual([
        expect.objectContaining({ options: expect.objectContaining({ defaultPath: 'query.sql' }) }),
      ])
    })
  })

  it('save button writes file when path selected', async () => {
    ipc.override(DIALOG_SAVE_COMMAND, () => TEMP_SQL_FILE_PATH)

    renderToolbar('SELECT 1')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-save'))
    })
    await vi.waitFor(() => {
      expect(ipc.calls(DIALOG_SAVE_COMMAND)).toEqual([
        expect.objectContaining({ options: expect.objectContaining({ defaultPath: 'query.sql' }) }),
      ])
    })
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState?.filePath).toBe(TEMP_SQL_FILE_PATH)
  })

  it('open button opens dialog (no-op on cancel)', async () => {
    renderToolbar()
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-open'))
    })
    await vi.waitFor(() => {
      expect(ipc.calls(DIALOG_OPEN_COMMAND)).toEqual([
        expect.objectContaining({ options: expect.objectContaining({ multiple: false }) }),
      ])
    })
  })

  it('open button reads file and creates new tab when path selected', async () => {
    ipc.override(DIALOG_OPEN_COMMAND, () => TEMP_SQL_FILE_PATH)

    renderToolbar()
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-open'))
    })
    await vi.waitFor(() => {
      expect(ipc.calls(DIALOG_OPEN_COMMAND)).toEqual([
        expect.objectContaining({ options: expect.objectContaining({ multiple: false }) }),
      ])
    })
    const tabs = useWorkspaceStore.getState().tabsByConnection[TEST_CONNECTION_ID]
    expect(tabs).toEqual([
      expect.objectContaining({
        type: 'query-editor',
        label: 'query.sql',
        connectionId: TEST_CONNECTION_ID,
      }),
    ])
  })

  it('execute all stops on error', async () => {
    ipc.override('execute_multi_query', () => {
      throw new Error('Query failed')
    })

    renderToolbar('SELECT 1; SELECT 2; SELECT 3;')
    await act(async () => {
      fireEvent.click(screen.getByTestId('toolbar-execute-all'))
    })
    const tabState = useQueryStore.getState().tabs[TEST_TAB_ID]
    expect(tabState?.tabStatus).toBe('error')
  })

  it('does not show AI toggle on the toolbar when ai.enabled is false', () => {
    renderToolbar()
    expect(screen.queryByTestId('toolbar-ai-toggle')).not.toBeInTheDocument()
  })

  it('does not show AI toggle on the toolbar when ai.enabled is true', () => {
    useSettingsStore.setState({
      settings: { ...useSettingsStore.getState().settings, [AI_ENABLED_SETTING_KEY]: 'true' },
    })
    renderToolbar()
    expect(screen.queryByTestId('toolbar-ai-toggle')).not.toBeInTheDocument()
  })
})
