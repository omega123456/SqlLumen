import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Dropdown } from '../../../../components/common/Dropdown'

describe('Dropdown trigger variants', () => {
  const options = [
    { value: 'a', label: 'Alpha' },
    { value: 'b', label: 'Beta' },
  ]

  it('defaults to a medium full-width trigger without field state flags', () => {
    render(<Dropdown id="d" ariaLabel="Pick" options={options} value="a" onChange={vi.fn()} />)

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).toHaveAttribute('data-size', 'md')
    expect(trigger).toHaveAttribute('data-width', 'fill')
    expect(trigger).not.toHaveAttribute('data-modified')
    expect(trigger).not.toHaveAttribute('data-null')
  })

  it('flags the trigger while the list is open', async () => {
    const user = userEvent.setup()
    render(<Dropdown id="d" ariaLabel="Pick" options={options} value="a" onChange={vi.fn()} />)

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).not.toHaveAttribute('data-open')

    await user.click(trigger)

    expect(trigger).toHaveAttribute('data-open')
  })

  it('exposes the small content-width trigger', () => {
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="a"
        onChange={vi.fn()}
        triggerSize="sm"
        triggerWidth="auto"
      />
    )

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).toHaveAttribute('data-size', 'sm')
    expect(trigger).toHaveAttribute('data-width', 'auto')
  })

  it.each(['cell', 'monoCell', 'field'] as const)('exposes the %s trigger size', (triggerSize) => {
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="a"
        onChange={vi.fn()}
        triggerSize={triggerSize}
      />
    )

    expect(screen.getByRole('combobox', { name: 'Pick' })).toHaveAttribute('data-size', triggerSize)
  })

  it('flags the invalid and waiting trigger states', () => {
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="a"
        onChange={vi.fn()}
        invalid
        waiting
        disabled
      />
    )

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).toHaveAttribute('data-invalid', 'true')
    expect(trigger).toHaveAttribute('data-waiting', 'true')
  })

  it('does not flag a valid, idle trigger', () => {
    render(<Dropdown id="d" ariaLabel="Pick" options={options} value="a" onChange={vi.fn()} />)

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).not.toHaveAttribute('data-invalid')
    expect(trigger).not.toHaveAttribute('data-waiting')
  })

  it('flags the modified and NULL field state on the trigger', () => {
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="a"
        onChange={vi.fn()}
        fieldState={{ modified: true, isNull: true }}
      />
    )

    const trigger = screen.getByRole('combobox', { name: 'Pick' })
    expect(trigger).toHaveAttribute('data-modified', 'true')
    expect(trigger).toHaveAttribute('data-null', 'true')
  })

  it('marks the selected and disabled options through aria attributes', async () => {
    const user = userEvent.setup()
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={[...options, { value: 'c', label: 'Gamma', disabled: true }]}
        value="b"
        onChange={vi.fn()}
      />
    )

    await user.click(screen.getByRole('combobox', { name: 'Pick' }))

    expect(screen.getByRole('option', { name: 'Beta' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('option', { name: 'Alpha' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('option', { name: 'Gamma' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('renders multi-select options with a check mark slot', async () => {
    const user = userEvent.setup()
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        multiple
        options={options}
        value={['a']}
        onChange={vi.fn()}
      />
    )

    await user.click(screen.getByRole('button', { name: 'Pick' }))

    expect(screen.getByRole('option', { name: 'Alpha' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('option', { name: 'Beta' })).toHaveAttribute('aria-selected', 'false')
  })

  it('renders the field trigger chrome by default', () => {
    render(<Dropdown id="d" ariaLabel="Pick" options={options} value="a" onChange={vi.fn()} />)

    expect(screen.getByRole('combobox', { name: 'Pick' })).toHaveAttribute('data-chrome', 'field')
  })

  it('renders the combo trigger width', () => {
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="a"
        onChange={vi.fn()}
        triggerWidth="combo"
      />
    )

    expect(screen.getByRole('combobox', { name: 'Pick' })).toHaveAttribute('data-width', 'combo')
  })

  it.each(['gridCell', 'gridCellOverlay'] as const)(
    'renders the %s trigger chrome and still opens the list',
    async (chrome) => {
      const user = userEvent.setup()
      render(
        <Dropdown
          id="d"
          ariaLabel="Pick"
          options={options}
          value="a"
          onChange={vi.fn()}
          triggerChrome={chrome}
        />
      )
      const trigger = screen.getByRole('combobox', { name: 'Pick' })

      await user.click(trigger)

      expect(trigger).toHaveAttribute('data-chrome', chrome)
      expect(screen.getByRole('listbox', { name: 'Pick' })).toBeInTheDocument()
    }
  )

  it('renders the inline trigger with a heading, check-marked options and a footer', async () => {
    const user = userEvent.setup()
    render(
      <Dropdown
        id="d"
        ariaLabel="Pick"
        options={options}
        value="b"
        onChange={vi.fn()}
        triggerChrome="inline"
        optionChrome="check"
        panelHeading="Choose a letter"
        panelFooter="Applies to this chat."
        maxPanelHeight={400}
      />
    )
    const trigger = screen.getByRole('combobox', { name: 'Pick' })

    await user.click(trigger)

    expect(trigger).toHaveAttribute('data-chrome', 'inline')
    expect(screen.getByRole('listbox')).toHaveTextContent(
      'Choose a letterAlphaBetaApplies to this chat.'
    )
    expect(screen.getByRole('option', { name: 'Alpha' }).querySelector('svg')).toBeNull()
    expect(screen.getByRole('option', { name: 'Beta' }).querySelector('svg')).not.toBeNull()
  })
})
