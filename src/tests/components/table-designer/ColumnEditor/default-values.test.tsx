import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { useTableDesignerStore } from '../../../../stores/table-designer-store'
import { TEST_TAB_ID } from '../../../helpers/test-constants'
import {
  makeTabState,
  setUpColumnEditorTest,
  renderEditor,
  openDefaultModePicker,
  selectDefaultMode,
} from './test-helpers'

describe('ColumnEditor', () => {
  beforeEach(() => {
    setUpColumnEditorTest()
  })

  it('checking PK also clears nullable and unchecking PK clears auto increment', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-pk-1'))
    expect(getTab()?.currentSchema.columns[1]?.nullable).toBe(false)

    await act(async () => {
      useTableDesignerStore
        .getState()
        .updateColumn(TEST_TAB_ID, { index: 1, field: 'isAutoIncrement', value: true })
    })
    expect(getTab()?.currentSchema.columns[1]?.isAutoIncrement).toBe(true)

    await user.click(screen.getByTestId('column-pk-1'))
    expect(getTab()?.currentSchema.columns[1]?.isAutoIncrement).toBe(false)
  })

  it('default value dropdown updates to NULL and custom value', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-default-0'))
    await user.click(await screen.findByRole('option', { name: 'NULL' }))
    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'NULL_DEFAULT',
    })

    await user.click(screen.getByTestId('column-default-0'))
    await user.click(await screen.findByRole('option', { name: 'Custom' }))
    const customInput = screen.getByTestId('column-default-input-0')
    fireEvent.change(customInput, { target: { value: '42' } })

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
        tag: 'LITERAL',
        value: '42',
      })
    })
  })

  it('custom default mode still allows switching back to No Default', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Custom' }))
    expect(screen.getByTestId('column-default-input-0')).toBeInTheDocument()

    await user.type(screen.getByTestId('column-default-input-0'), 'some_val')

    await selectDefaultMode(user, 0, 'No default')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    expect(screen.queryByTestId('column-default-input-0')).not.toBeInTheDocument()
    expect(screen.getByTestId('column-default-0')).toBeInTheDocument()
  })

  it('selecting Expression from the Dropdown transitions to input mode', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Expression' }))

    expect(screen.getByTestId('column-default-input-0')).toBeInTheDocument()
    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'EXPRESSION',
      value: '',
    })
  })

  it('switching from Expression to Custom preserves the entered value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'EXPRESSION' as const, value: 'NOW()' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    await selectDefaultMode(user, 0, 'Custom')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'LITERAL',
      value: 'NOW()',
    })
  })

  it('switching from Custom back to No Default clears the value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'active' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    await selectDefaultMode(user, 0, 'No default')

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    expect(screen.queryByTestId('column-default-input-0')).not.toBeInTheDocument()
  })

  it('Escape in Custom input mode reverts to the DefaultValueModel captured at focus time', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-default-0'))
    await user.click(screen.getByRole('option', { name: 'Custom' }))

    const input = screen.getByTestId('column-default-input-0')
    await user.click(input)
    await user.type(input, 'draft_value')
    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
        tag: 'LITERAL',
        value: 'draft_value',
      })
    })

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({ tag: 'NO_DEFAULT' })
    })
  })

  it('Alt+ArrowDown in the TextInput opens the mode Dropdown', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'hello' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    await user.click(screen.getByTestId('column-default-input-0'))
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}')

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'No default' })).toBeInTheDocument()
    })
  })

  it('clicking mode icon opens Dropdown, clicking away dismisses without changing value', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            defaultValue: { tag: 'LITERAL' as const, value: 'test' },
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    await openDefaultModePicker(user, 0)

    await user.click(document.body)

    await waitFor(() => {
      expect(screen.queryByRole('option', { name: 'No default' })).not.toBeInTheDocument()
    })

    expect(getTab()?.currentSchema.columns[0]?.defaultValue).toEqual({
      tag: 'LITERAL',
      value: 'test',
    })
  })
})
