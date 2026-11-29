import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DdlPreviewTab } from '../../../components/table-designer/DdlPreviewTab'
import { useTableDesignerStore } from '../../../stores/table-designer-store'
import type { TableDesignerTabState } from '../../../stores/table-designer-store'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../../helpers/test-constants'

let writeClipboardTextSpy: ReturnType<typeof vi.spyOn>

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
    ddl: "CREATE TABLE `users` (\n  `id` BIGINT NOT NULL AUTO_INCREMENT,\n  `name` VARCHAR(255) NOT NULL DEFAULT 'guest',\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;",
    ddlWarnings: [],
    isDdlLoading: false,
    ddlError: null,
    validationErrors: {},
    pendingNavigationAction: null,
    selectedSubTab: 'ddl',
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

describe('DdlPreviewTab', () => {
  beforeEach(() => {
    useTableDesignerStore.getState().cleanupTab(TEST_TAB_ID)
    useTableDesignerStore.setState({ tabs: {} })
    writeClipboardTextSpy = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockImplementation(() => Promise.resolve())
  })

  it('renders DDL string from store', () => {
    seedStore()
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('ddl-preview-code')).toHaveTextContent('CREATE TABLE `users`')
  })

  it('shows Generating state when isDdlLoading is true', () => {
    seedStore({ isDdlLoading: true })
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('ddl-preview-loading')).toHaveTextContent('Generating...')
  })

  it('shows error message when ddlError is set', () => {
    seedStore({ ddlError: 'Failed to generate DDL' })
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    expect(screen.getByTestId('ddl-preview-error')).toHaveTextContent('Failed to generate DDL')
  })

  it('Copy button writes ddl to clipboard', async () => {
    seedStore()
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    const copyButton = screen.getByTestId('ddl-preview-copy')
    expect(copyButton).toBeEnabled()

    fireEvent.click(copyButton)

    await waitFor(() => {
      expect(writeClipboardTextSpy).toHaveBeenCalledWith(makeTabState().ddl)
    })
  })

  it('applies syntax highlighting — keywords are tagged as keyword tokens', () => {
    seedStore()
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    const createKeyword = screen.getByText('CREATE')
    expect(createKeyword).toHaveAttribute('data-token', 'keyword')
  })

  it('applies syntax highlighting — identifiers are tagged as identifier tokens', () => {
    seedStore()
    render(<DdlPreviewTab tabId={TEST_TAB_ID} />)

    const identifier = screen.getAllByText('`users`')[0]
    expect(identifier).toHaveAttribute('data-token', 'identifier')
  })
})
