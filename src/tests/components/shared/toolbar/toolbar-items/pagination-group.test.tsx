import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PaginationGroup } from '../../../../../components/shared/toolbar/PaginationGroup'

const SELECTED_PAGE_SIZE = 500
const SUBMITTED_PAGE_NUMBER = 12

describe('PaginationGroup', () => {
  it('renders page size select with all options', async () => {
    const user = userEvent.setup()
    render(
      <PaginationGroup
        currentPage={1}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    const combo = screen.getByTestId('page-size-select')
    expect(combo).toBeInTheDocument()
    expect(combo).toHaveTextContent('1000')

    await user.click(combo)
    const labels = screen.getAllByRole('option').map((option) => option.getAttribute('aria-label'))
    expect(labels).toEqual(['100', '500', '1000', '5000'])
  })

  it('renders page indicator text', () => {
    render(
      <PaginationGroup
        currentPage={3}
        totalPages={10}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByTestId('page-indicator')).toHaveTextContent('Page 3 of 10')
  })

  it('renders prev and next navigation buttons', () => {
    render(
      <PaginationGroup
        currentPage={2}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByTestId('pagination-prev')).toBeInTheDocument()
    expect(screen.getByTestId('pagination-next')).toBeInTheDocument()
  })

  it('disables prev button on page 1', () => {
    render(
      <PaginationGroup
        currentPage={1}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByTestId('pagination-prev')).toBeDisabled()
    expect(screen.getByTestId('pagination-next')).not.toBeDisabled()
  })

  it('disables next button on last page', () => {
    render(
      <PaginationGroup
        currentPage={5}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByTestId('pagination-prev')).not.toBeDisabled()
    expect(screen.getByTestId('pagination-next')).toBeDisabled()
  })

  it('disables both buttons when disabled prop is true', () => {
    render(
      <PaginationGroup
        currentPage={3}
        totalPages={5}
        pageSize={1000}
        disabled={true}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByTestId('pagination-prev')).toBeDisabled()
    expect(screen.getByTestId('pagination-next')).toBeDisabled()
  })

  it('calls onPrevPage when prev button is clicked', () => {
    const onPrevPage = vi.fn()
    render(
      <PaginationGroup
        currentPage={3}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={onPrevPage}
        onNextPage={() => {}}
      />
    )

    fireEvent.click(screen.getByTestId('pagination-prev'))
    expect(onPrevPage).toHaveBeenCalledOnce()
  })

  it('calls onNextPage when next button is clicked', () => {
    const onNextPage = vi.fn()
    render(
      <PaginationGroup
        currentPage={3}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={onNextPage}
      />
    )

    fireEvent.click(screen.getByTestId('pagination-next'))
    expect(onNextPage).toHaveBeenCalledOnce()
  })

  it('calls onPageSizeChange with parsed number', async () => {
    const user = userEvent.setup()
    const onPageSizeChange = vi.fn()
    render(
      <PaginationGroup
        currentPage={1}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={onPageSizeChange}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    await user.click(screen.getByTestId('page-size-select'))
    await user.click(screen.getByRole('option', { name: '500' }))
    expect(onPageSizeChange).toHaveBeenCalledWith(SELECTED_PAGE_SIZE)
  })

  it('renders the page size dropdown as a small combo', async () => {
    const user = userEvent.setup()
    render(
      <PaginationGroup
        currentPage={1}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    const trigger = screen.getByTestId('page-size-select')
    expect(trigger).toHaveAttribute('data-size', 'sm')
    expect(trigger).toHaveAttribute('data-width', 'combo')

    await user.click(trigger)

    const listbox = screen.getByRole('listbox', { name: 'Page size' })
    await waitFor(() => expect(listbox).toBeInTheDocument())
  })

  it('has correct aria-labels', () => {
    render(
      <PaginationGroup
        currentPage={1}
        totalPages={5}
        pageSize={1000}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
      />
    )

    expect(screen.getByLabelText('Page size')).toBeInTheDocument()
    expect(screen.getByLabelText('Previous page')).toBeInTheDocument()
    expect(screen.getByLabelText('Next page')).toBeInTheDocument()
  })

  it('renders unknown-total pagination with editable current page input', async () => {
    const user = userEvent.setup()
    render(
      <PaginationGroup
        paginationMode="unknown"
        currentPage={3}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
        onPageSubmit={() => {}}
      />
    )

    expect(screen.queryByTestId('page-indicator')).not.toBeInTheDocument()
    const input = screen.getByTestId<HTMLInputElement>('pagination-page-input')
    expect(input).toHaveValue('3')
    expect(screen.getByLabelText('Current page')).toBeInTheDocument()

    await user.click(input)
  })

  it('submits typed page on Enter in unknown-total mode', async () => {
    const user = userEvent.setup()
    const onPageSubmit = vi.fn()
    render(
      <PaginationGroup
        paginationMode="unknown"
        currentPage={2}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
        onPageSubmit={onPageSubmit}
      />
    )

    const input = screen.getByTestId<HTMLInputElement>('pagination-page-input')
    await user.clear(input)
    await user.type(input, '12{Enter}')

    expect(onPageSubmit).toHaveBeenCalledWith(SUBMITTED_PAGE_NUMBER)
  })

  it('submits page 1 for invalid unknown-total input', async () => {
    const user = userEvent.setup()
    const onPageSubmit = vi.fn()
    render(
      <PaginationGroup
        paginationMode="unknown"
        currentPage={4}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
        onPageSubmit={onPageSubmit}
      />
    )

    const input = screen.getByTestId<HTMLInputElement>('pagination-page-input')
    await user.clear(input)
    await user.type(input, '0{Enter}')
    expect(onPageSubmit).toHaveBeenCalledWith(1)
  })

  it('submits page 1 for partially numeric unknown-total input', async () => {
    const user = userEvent.setup()
    const onPageSubmit = vi.fn()
    render(
      <PaginationGroup
        paginationMode="unknown"
        currentPage={4}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
        onPageSubmit={onPageSubmit}
      />
    )

    const input = screen.getByTestId<HTMLInputElement>('pagination-page-input')
    await user.clear(input)
    await user.type(input, '2abc{Enter}')
    expect(onPageSubmit).toHaveBeenCalledWith(1)
  })

  it('reverts unknown-total page input on blur without submit', async () => {
    const user = userEvent.setup()
    render(
      <PaginationGroup
        paginationMode="unknown"
        currentPage={7}
        pageSize={500}
        onPageSizeChange={() => {}}
        onPrevPage={() => {}}
        onNextPage={() => {}}
        onPageSubmit={() => {}}
      />
    )

    const input = screen.getByTestId<HTMLInputElement>('pagination-page-input')
    await user.clear(input)
    await user.type(input, '33')
    fireEvent.blur(input)
    expect(input).toHaveValue('7')
  })
})
