import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  makeDefaultSchema,
  makeTabState,
  setUpColumnEditorTest,
  renderEditor,
} from './test-helpers'

describe('ColumnEditor', () => {
  beforeEach(() => {
    setUpColumnEditorTest()
  })

  it('changing the type dropdown updates the column type in store', async () => {
    const { user, getTab } = renderEditor()

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'TEXT' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('TEXT')
  })

  it('changing type clears an existing type modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'INT',
            typeModifier: 'UNSIGNED',
          },
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'VARCHAR' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('VARCHAR')
    expect(getTab()?.currentSchema.columns[1]?.typeModifier).toBe('')
  })

  it('changing a new column type to TINYINT resets length to the type default and enables signedness', async () => {
    const { user } = renderEditor()

    await user.click(screen.getByTestId('column-editor-add'))

    await user.click(screen.getByTestId('column-type-2'))
    await user.click(screen.getByRole('option', { name: 'TINYINT' }))

    expect(screen.getByTestId('column-length-2')).toHaveValue('4')
    expect(screen.getByTestId('column-signedness-2')).toBeEnabled()
    expect(screen.getByTestId('column-signedness-2')).toHaveTextContent('Signed')
  })

  it('signedness toggles preserve non-signed modifiers like ZEROFILL', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeDefaultSchema(),
        columns: [
          {
            ...makeDefaultSchema().columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeDefaultSchema().columns[1],
        ],
      },
    })

    await user.click(screen.getByTestId('column-signedness-0'))
    await user.click(screen.getByRole('option', { name: 'Signed' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('ZEROFILL')

    await user.click(screen.getByTestId('column-signedness-0'))
    await user.click(screen.getByRole('option', { name: 'Unsigned' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED ZEROFILL')
  })

  it('signedness dropdown shows unsigned for composite modifiers and Escape restores the full modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeDefaultSchema(),
        columns: [
          {
            ...makeDefaultSchema().columns[0],
            type: 'INT',
            typeModifier: 'UNSIGNED ZEROFILL',
          },
          makeDefaultSchema().columns[1],
        ],
      },
    })

    const signedness = screen.getByTestId('column-signedness-0')
    expect(signedness).toHaveTextContent('Unsigned')

    await user.click(signedness)
    await user.click(screen.getByRole('option', { name: 'Signed' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('ZEROFILL')

    await user.keyboard('{Escape}')
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED ZEROFILL')
    expect(screen.getByTestId('column-signedness-0')).toHaveTextContent('Unsigned')
  })

  it('re-selecting the same type preserves non-signed modifiers like BINARY', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'CHAR',
            length: '36',
            typeModifier: 'BINARY',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
      originalSchema: {
        ...makeDefaultSchema(),
        columns: [
          {
            ...makeDefaultSchema().columns[0],
            type: 'CHAR',
            length: '36',
            typeModifier: 'BINARY',
          },
          makeDefaultSchema().columns[1],
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-0'))
    await user.click(screen.getByRole('option', { name: 'CHAR' }))

    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('BINARY')
  })

  it('length input clamps values to the selected type maximum', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'TINYINT',
            length: '4',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const lengthInput = screen.getByTestId('column-length-0')
    await user.clear(lengthInput)
    await user.type(lengthInput, '255')

    expect(lengthInput).toHaveValue('4')
    expect(getTab()?.currentSchema.columns[0]).toMatchObject({ length: '4' })
  })

  it('signedness is type-aware, can be toggled for numeric types, and clears for non-numeric types', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'INT',
            typeModifier: '',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const signednessSelect = screen.getByTestId('column-signedness-0')
    expect(signednessSelect).toBeEnabled()

    await user.click(signednessSelect)
    await user.click(screen.getByRole('option', { name: 'Unsigned' }))
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('UNSIGNED')

    await user.click(screen.getByTestId('column-type-0'))
    await user.click(screen.getByRole('option', { name: 'VARCHAR' }))

    expect(screen.getByTestId('column-signedness-0')).toBeDisabled()
    expect(screen.getByTestId('column-signedness-0')).toHaveTextContent('Signed')
    expect(getTab()?.currentSchema.columns[0]?.typeModifier).toBe('')
  })

  it('re-selecting the same type preserves an existing type modifier', async () => {
    const { user, getTab } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'INT',
            typeModifier: 'UNSIGNED',
          },
        ],
      },
    })

    await user.click(screen.getByTestId('column-type-1'))
    await user.click(screen.getByRole('option', { name: 'INT' }))

    expect(getTab()?.currentSchema.columns[1]?.type).toBe('INT')
    expect(getTab()?.currentSchema.columns[1]?.typeModifier).toBe('UNSIGNED')
  })

  it('Length field disabled for types in TYPES_WITHOUT_LENGTH', () => {
    renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            type: 'TEXT',
          },
        ],
      },
    })

    expect(screen.getByTestId('column-length-1')).toBeDisabled()
  })

  it('Length field enabled for VARCHAR', () => {
    renderEditor()

    expect(screen.getByTestId('column-length-1')).not.toBeDisabled()
  })

  it('marks the Name cell invalid when a validation error exists', () => {
    renderEditor({
      validationErrors: {
        'columns.1.name': 'Duplicate column name',
      },
    })

    expect(screen.getByTestId('column-name-1')).toHaveAttribute('aria-invalid', 'true')
  })
})
