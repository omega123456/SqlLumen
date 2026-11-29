import { screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  columnNames,
  makeDefaultSchema,
  makeTabState,
  setUpColumnEditorTest,
  renderEditor,
} from './test-helpers'

describe('ColumnEditor', () => {
  beforeEach(() => {
    setUpColumnEditorTest()
  })

  it('Tab key on Name input focuses the Type input', async () => {
    const { user } = renderEditor()

    const nameInput = screen.getByTestId('column-name-0')
    await user.click(nameInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(screen.getByTestId('column-type-0')).toHaveFocus()
    })
  })

  it('Enter key on Name input blurs and moves to next row', async () => {
    const { user } = renderEditor()

    const nameInput = screen.getByTestId('column-name-0')
    await user.click(nameInput)
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(screen.getByTestId('column-name-1')).toHaveFocus()
    })
    expect(nameInput).not.toHaveFocus()
  })

  it('Escape key reverts uncommitted Name change', async () => {
    const { user, getTab } = renderEditor()

    const nameInput = screen.getByTestId('column-name-1')
    await user.click(nameInput)
    await user.clear(nameInput)
    await user.type(nameInput, 'temporary_name')

    expect(getTab()?.currentSchema.columns[1]?.name).toBe('temporary_name')

    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(getTab()?.currentSchema.columns[1]?.name).toBe('email')
    })
    expect(screen.getByTestId('column-name-1')).toHaveValue('email')
  })

  it('Shift-Tab on Type input focuses the previous Name input', async () => {
    const { user } = renderEditor()

    const typeInput = screen.getByTestId('column-type-0')
    await user.click(typeInput)
    await user.keyboard('{Shift>}{Tab}{/Shift}')

    await waitFor(() => {
      expect(screen.getByTestId('column-name-0')).toHaveFocus()
    })
  })

  it('Tab on last comment input adds a new row and focuses the new Name input', async () => {
    const { user, getTab } = renderEditor()

    const commentInput = screen.getByTestId('column-comment-1')
    await user.click(commentInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(columnNames(getTab)).toEqual(['id', 'email', ''])
      expect(screen.getByTestId('column-name-2')).toHaveFocus()
    })
  })

  it('Escape on comment input reverts uncommitted comment change', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          makeTabState().currentSchema.columns[0],
          {
            ...makeTabState().currentSchema.columns[1],
            comment: 'existing comment',
          },
        ],
      },
      originalSchema: {
        ...makeDefaultSchema(),
        columns: [
          makeDefaultSchema().columns[0],
          {
            ...makeDefaultSchema().columns[1],
            comment: 'existing comment',
          },
        ],
      },
    })

    const commentInput = screen.getByTestId('column-comment-1')
    await user.click(commentInput)
    await user.clear(commentInput)
    await user.type(commentInput, 'draft comment')
    await user.keyboard('{Escape}')

    await waitFor(() => {
      expect(screen.getByTestId('column-comment-1')).toHaveValue('existing comment')
    })
  })

  it('Tab skips disabled length input and focuses the Default dropdown', async () => {
    const { user } = renderEditor({
      currentSchema: {
        ...makeTabState().currentSchema,
        columns: [
          {
            ...makeTabState().currentSchema.columns[0],
            type: 'TEXT',
            length: '',
          },
          makeTabState().currentSchema.columns[1],
        ],
      },
    })

    const typeInput = screen.getByTestId('column-type-0')
    await user.click(typeInput)
    await user.keyboard('{Tab}')

    await waitFor(() => {
      expect(screen.getByTestId('column-default-0')).toHaveFocus()
    })
  })
})
