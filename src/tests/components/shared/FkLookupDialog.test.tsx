import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as canvasGridModule from '../../../components/shared/glide/CanvasBaseGridView'
import { FkLookupDialog } from '../../../components/shared/FkLookupDialog'
import { makePrimaryKey, makeTableColumnMeta } from '../../helpers/column-meta-fixtures'
import { replaceModuleExport } from '../../helpers/dom-test-utils'
import { ipc } from '../../ipc-mock'

const originalCanvasBaseGridView = canvasGridModule.CanvasBaseGridView

const response = {
  columns: [
    makeTableColumnMeta({
      name: 'id',
      dataType: 'int',
      isNullable: false,
      isPrimaryKey: true,
      isUniqueKey: true,
    }),
    makeTableColumnMeta({ name: 'label', dataType: 'varchar' }),
    makeTableColumnMeta({ name: 'enabled', dataType: 'tinyint', isNullable: false }),
  ],
  rows: [[1, 'One', '\u0001']],
  currentPage: 1,
  pageSize: 100,
  primaryKey: makePrimaryKey(['id']),
  executionTimeMs: 12,
}

const props = {
  isOpen: true,
  onClose: vi.fn(),
  onApply: vi.fn(),
  connectionId: 'c1',
  database: 'app',
  sourceTable: 'orders',
  sourceColumn: 'customer_id',
  currentValue: null,
  referencedTable: 'customers',
  referencedColumn: 'id',
  isReadOnly: false,
}

type CanvasGridProps = React.ComponentPropsWithoutRef<typeof canvasGridModule.CanvasBaseGridView>
type CanvasGridRef = React.ComponentRef<typeof canvasGridModule.CanvasBaseGridView>

const canvasCalls: unknown[] = []

describe('FkLookupDialog', () => {
  beforeEach(() => {
    ipc.override('fetch_table_data', () => response)
    canvasCalls.length = 0
    replaceModuleExport(
      canvasGridModule,
      'CanvasBaseGridView',
      React.forwardRef<CanvasGridRef, CanvasGridProps>((props, ref) => {
        canvasCalls.push(props)
        return React.createElement(originalCanvasBaseGridView, {
          ...props,
          ref,
        })
      })
    )
  })

  it('renders FK lookup results', async () => {
    render(<FkLookupDialog {...props} />)
    expect(screen.getByTestId('fk-lookup-loading')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('fk-lookup-grid')).toBeInTheDocument())
    expect(screen.getByTestId('fk-lookup-title')).toHaveTextContent('customers.id')
    const gridProps = canvasCalls[canvasCalls.length - 1] as {
      rows: Record<string, unknown>[]
    }
    expect(gridProps.rows[0].enabled).toBe(1)
  })

  it('selecting a row fires apply callback', async () => {
    const onApply = vi.fn()
    const onClose = vi.fn()
    const user = userEvent.setup()

    render(<FkLookupDialog {...props} onApply={onApply} onClose={onClose} />)
    await waitFor(() => expect(screen.getByTestId('fk-lookup-grid')).toBeInTheDocument())
    const gridProps = canvasCalls[canvasCalls.length - 1] as {
      rows: Record<string, unknown>[]
      onRowClick: (row: Record<string, unknown>) => void
    }
    act(() => {
      gridProps.onRowClick(gridProps.rows[0])
    })
    await user.click(screen.getByTestId('fk-lookup-apply'))
    expect(onApply).toHaveBeenCalledWith(1)
    expect(onClose).toHaveBeenCalled()
  })

  it('double-clicking a row applies immediately', async () => {
    const onApply = vi.fn()
    const onClose = vi.fn()
    render(<FkLookupDialog {...props} onApply={onApply} onClose={onClose} />)
    await waitFor(() => expect(screen.getByTestId('fk-lookup-grid')).toBeInTheDocument())
    const gridProps = canvasCalls[canvasCalls.length - 1] as {
      rows: Record<string, unknown>[]
      onRowDoubleClicked: (row: Record<string, unknown>) => void
    }

    act(() => {
      gridProps.onRowDoubleClicked(gridProps.rows[0])
    })

    expect(onApply).toHaveBeenCalledWith(1)
    expect(onClose).toHaveBeenCalled()
  })

  it('closing fires cancel callback', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<FkLookupDialog {...props} onClose={onClose} />)
    await user.click(screen.getByTestId('fk-lookup-cancel'))
    expect(onClose).toHaveBeenCalled()
  })

  it('filtering reloads data with filter model', async () => {
    const user = userEvent.setup()
    render(<FkLookupDialog {...props} />)
    await waitFor(() => expect(screen.getByTestId('fk-lookup-grid')).toBeInTheDocument())
    await user.click(screen.getByTestId('fk-lookup-btn-filter'))
    await user.click(screen.getByTestId('filter-add-button'))
    await user.type(screen.getByTestId('filter-value-input'), 'One')
    await user.click(screen.getByTestId('filter-apply-button'))
    await waitFor(() => {
      expect(ipc.calls('fetch_table_data')).toContainEqual(
        expect.objectContaining({
          payload: expect.objectContaining({
            filterModel: [expect.objectContaining({ value: 'One' })],
          }),
        })
      )
    })
  })
})
