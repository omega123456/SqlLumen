import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Slider } from '../../../components/common/Slider'

const SLIDER_MIDPOINT = 50
const SLIDER_MAX = 100
const UPDATED_SLIDER_VALUE = 75

describe('Slider', () => {
  it('renders with correct min/max/step attributes', () => {
    render(<Slider min={0} max={100} step={1} value={50} onChange={() => {}} />)

    const slider = screen.getByRole('slider')
    expect(slider).toHaveAttribute('min', '0')
    expect(slider).toHaveAttribute('max', '100')
    expect(slider).toHaveAttribute('step', '1')
  })

  it('shows current value', () => {
    render(<Slider min={0} max={100} step={1} value={42} onChange={() => {}} />)

    expect(screen.getByText('42')).toBeInTheDocument()
  })

  it('onChange called with correct value on input event', () => {
    const onChange = vi.fn()
    render(<Slider min={0} max={100} step={1} value={50} onChange={onChange} />)

    const slider = screen.getByRole('slider')
    fireEvent.change(slider, { target: { value: String(UPDATED_SLIDER_VALUE) } })

    expect(onChange).toHaveBeenCalledWith(UPDATED_SLIDER_VALUE)
  })

  it('has accessible aria attributes', () => {
    render(<Slider min={10} max={200} step={5} value={50} onChange={() => {}} label="Font size" />)

    const slider = screen.getByRole('slider')
    expect(slider).toHaveAttribute('aria-label', 'Font size')
    expect(slider).toHaveAttribute('aria-valuenow', '50')
    expect(slider).toHaveAttribute('aria-valuemin', '10')
    expect(slider).toHaveAttribute('aria-valuemax', '200')
  })

  it('renders label when provided', () => {
    render(<Slider min={0} max={100} step={1} value={50} onChange={() => {}} label="Volume" />)

    expect(screen.getByText('Volume')).toBeInTheDocument()
  })

  it('disabled state works', () => {
    render(<Slider min={0} max={100} step={1} value={50} onChange={() => {}} disabled />)

    const slider = screen.getByRole('slider')
    expect(slider).toBeDisabled()
  })

  it('uses default aria-label when no label prop', () => {
    render(<Slider min={0} max={100} step={1} value={50} onChange={() => {}} />)

    const slider = screen.getByRole('slider')
    expect(slider).toHaveAttribute('aria-label', 'Slider')
  })

  it.each([
    [0, '0% 100%'],
    [SLIDER_MIDPOINT, '50% 100%'],
    [SLIDER_MAX, '100% 100%'],
  ])('fills %i percent of the track', (value, backgroundSize) => {
    render(<Slider min={0} max={SLIDER_MAX} step={1} value={value} onChange={() => {}} />)

    expect(screen.getByRole('slider')).toHaveStyle({ backgroundSize })
  })

  it('leaves the track empty when the range is empty', () => {
    render(<Slider min={5} max={5} step={1} value={5} onChange={() => {}} />)

    expect(screen.getByRole('slider')).toHaveStyle({ backgroundSize: '0% 100%' })
  })
})
