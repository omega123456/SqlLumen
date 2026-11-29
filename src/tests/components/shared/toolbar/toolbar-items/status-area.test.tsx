import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusArea } from '../../../../../components/shared/toolbar/StatusArea'

describe('StatusArea', () => {
  it('renders nothing visible for idle status', () => {
    render(<StatusArea status="idle" />)

    const area = screen.getByTestId('status-area')
    expect(area).toBeInTheDocument()
    expect(screen.queryByTestId('status-loading')).not.toBeInTheDocument()
    expect(screen.queryByTestId('status-success')).not.toBeInTheDocument()
    expect(screen.queryByTestId('status-error')).not.toBeInTheDocument()
  })

  it('renders loading indicator', () => {
    render(<StatusArea status="loading" />)

    expect(screen.getByTestId('status-loading')).toBeInTheDocument()
    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('renders success state with row count', () => {
    render(<StatusArea status="success" totalRows={42} />)

    expect(screen.getByTestId('status-success')).toBeInTheDocument()
    expect(screen.getByText('42 rows')).toBeInTheDocument()
  })

  it('renders success state with row count and execution time', () => {
    render(<StatusArea status="success" totalRows={100} executionTimeMs={250} />)

    expect(screen.getByTestId('status-success')).toBeInTheDocument()
    expect(screen.getByText('100 rows')).toBeInTheDocument()
    expect(screen.getByTestId('status-execution-time')).toHaveTextContent('250 ms')
  })

  it('renders success state without execution time when not provided', () => {
    render(<StatusArea status="success" totalRows={50} />)

    expect(screen.getByTestId('status-success')).toBeInTheDocument()
    expect(screen.queryByTestId('status-execution-time')).not.toBeInTheDocument()
  })

  it('renders a preformatted count node in place of the numeric count', () => {
    render(<StatusArea status="success" totalRows={12340} countLabel="2,340 of 12,340 rows" />)
    expect(screen.getByText('2,340 of 12,340 rows')).toBeInTheDocument()
    expect(screen.queryByText('12340 rows')).not.toBeInTheDocument()
  })

  it('renders a custom loading label in place of "Loading..."', () => {
    render(<StatusArea status="loading" loadingLabel="Copying… 4,000 of 12,340" />)
    expect(screen.getByTestId('status-loading')).toHaveTextContent('Copying… 4,000 of 12,340')
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
  })

  it('renders success fallback text when totalRows is not provided', () => {
    render(<StatusArea status="success" />)

    expect(screen.getByTestId('status-success')).toBeInTheDocument()
    expect(screen.getByText('Success')).toBeInTheDocument()
  })

  it('renders error state with message', () => {
    render(<StatusArea status="error" errorMessage="Connection refused" />)

    expect(screen.getByTestId('status-error')).toBeInTheDocument()
    expect(screen.getByText('Connection refused')).toBeInTheDocument()
  })

  it('renders error state with fallback when no message provided', () => {
    render(<StatusArea status="error" />)

    expect(screen.getByTestId('status-error')).toBeInTheDocument()
    expect(screen.getByText('Error')).toBeInTheDocument()
  })

  it('renders customContent prop', () => {
    render(
      <StatusArea
        status="success"
        totalRows={10}
        customContent={<span data-testid="custom">Extra info</span>}
      />
    )

    expect(screen.getByTestId('custom')).toBeInTheDocument()
    expect(screen.getByText('Extra info')).toBeInTheDocument()
  })

  it('renders customContent with idle status', () => {
    render(
      <StatusArea
        status="idle"
        customContent={<span data-testid="custom-idle">Idle content</span>}
      />
    )

    expect(screen.queryByTestId('status-loading')).not.toBeInTheDocument()
    expect(screen.queryByTestId('status-success')).not.toBeInTheDocument()
    expect(screen.getByTestId('custom-idle')).toBeInTheDocument()
  })

  it('renders 0 rows correctly in success state', () => {
    render(<StatusArea status="success" totalRows={0} />)

    expect(screen.getByTestId('status-success')).toBeInTheDocument()
    expect(screen.getByText('0 rows')).toBeInTheDocument()
  })
})
