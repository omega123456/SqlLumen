import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ViewModeGroup } from '../../../../../components/shared/toolbar/ViewModeGroup'
import { ExportButton } from '../../../../../components/shared/toolbar/ExportButton'
import type { ViewMode } from '../../../../../types/shared-data-view'

describe('ViewModeGroup', () => {
  it('renders all available modes', () => {
    const modes: ViewMode[] = ['grid', 'form', 'text']
    render(<ViewModeGroup currentMode="grid" availableModes={modes} onModeChange={() => {}} />)

    expect(screen.getByTestId('view-mode-grid')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-form')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-text')).toBeInTheDocument()
  })

  it('renders only two modes when given two', () => {
    const modes: ViewMode[] = ['grid', 'form']
    render(<ViewModeGroup currentMode="grid" availableModes={modes} onModeChange={() => {}} />)

    expect(screen.getByTestId('view-mode-grid')).toBeInTheDocument()
    expect(screen.getByTestId('view-mode-form')).toBeInTheDocument()
    expect(screen.queryByTestId('view-mode-text')).not.toBeInTheDocument()
  })

  it('highlights the active mode', () => {
    render(
      <ViewModeGroup
        currentMode="form"
        availableModes={['grid', 'form', 'text']}
        onModeChange={() => {}}
      />
    )

    const gridBtn = screen.getByTestId('view-mode-grid')
    const formBtn = screen.getByTestId('view-mode-form')
    const textBtn = screen.getByTestId('view-mode-text')

    expect(formBtn).toHaveAttribute('data-active')
    expect(gridBtn).not.toHaveAttribute('data-active')
    expect(textBtn).not.toHaveAttribute('data-active')
  })

  it('calls onModeChange when a mode button is clicked', () => {
    const onModeChange = vi.fn()
    render(
      <ViewModeGroup
        currentMode="grid"
        availableModes={['grid', 'form', 'text']}
        onModeChange={onModeChange}
      />
    )

    fireEvent.click(screen.getByTestId('view-mode-text'))
    expect(onModeChange).toHaveBeenCalledWith('text')

    fireEvent.click(screen.getByTestId('view-mode-form'))
    expect(onModeChange).toHaveBeenCalledWith('form')
  })

  it('uses custom testIdPrefix', () => {
    render(
      <ViewModeGroup
        currentMode="grid"
        availableModes={['grid', 'form']}
        onModeChange={() => {}}
        testIdPrefix="custom"
      />
    )

    expect(screen.getByTestId('custom-grid')).toBeInTheDocument()
    expect(screen.getByTestId('custom-form')).toBeInTheDocument()
    expect(screen.getByTestId('custom-group')).toBeInTheDocument()
  })

  it('sets correct title attributes', () => {
    render(
      <ViewModeGroup
        currentMode="grid"
        availableModes={['grid', 'form', 'text']}
        onModeChange={() => {}}
      />
    )

    expect(screen.getByTitle('Grid view')).toBeInTheDocument()
    expect(screen.getByTitle('Form view')).toBeInTheDocument()
    expect(screen.getByTitle('Text view')).toBeInTheDocument()
  })
})

describe('ExportButton', () => {
  it('renders with Export text', () => {
    render(<ExportButton onClick={() => {}} />)

    const exportButton = screen.getByTestId('btn-export')
    expect(exportButton).toBeInTheDocument()
    expect(exportButton).toHaveTextContent('Export')
  })

  it('calls onClick when clicked', () => {
    const onClick = vi.fn()
    render(<ExportButton onClick={onClick} />)

    fireEvent.click(screen.getByTestId('btn-export'))
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('can be disabled', () => {
    render(<ExportButton disabled={true} onClick={() => {}} />)

    expect(screen.getByTestId('btn-export')).toBeDisabled()
  })

  it('is not disabled by default', () => {
    render(<ExportButton onClick={() => {}} />)

    expect(screen.getByTestId('btn-export')).not.toBeDisabled()
  })

  it('uses custom testId', () => {
    render(<ExportButton onClick={() => {}} testId="custom-export" />)

    expect(screen.getByTestId('custom-export')).toBeInTheDocument()
  })

  it('uses default testId when not provided', () => {
    render(<ExportButton onClick={() => {}} />)

    expect(screen.getByTestId('btn-export')).toBeInTheDocument()
  })
})
