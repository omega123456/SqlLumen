import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import { useRef } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap'

function TestDialog({ isOpen }: { isOpen: boolean }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useFocusTrap(dialogRef, isOpen)

  if (!isOpen) return null

  return (
    <div ref={dialogRef} data-testid="dialog">
      <input data-testid="input1" type="text" />
      <button data-testid="btn1">OK</button>
      <button data-testid="btn2">Cancel</button>
    </div>
  )
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('useFocusTrap', () => {
  it('focuses first focusable element on open', async () => {
    const { getByTestId } = render(<TestDialog isOpen={true} />)

    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })

    const input1 = getByTestId('input1')
    expect(document.activeElement).toBe(input1)
  })

  it('keeps focus in a field selected before the first dialog frame', async () => {
    const { getByTestId } = render(<TestDialog isOpen={true} />)
    const selected = getByTestId('btn2')
    selected.focus()
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    expect(selected).toHaveFocus()
  })

  it('does not render anything when not open', () => {
    const { queryByTestId } = render(<TestDialog isOpen={false} />)
    expect(queryByTestId('dialog')).not.toBeInTheDocument()
  })

  it('restores focus to previously-focused element on close', async () => {
    const externalButton = document.createElement('button')
    externalButton.textContent = 'External'
    document.body.appendChild(externalButton)
    externalButton.focus()
    expect(document.activeElement).toBe(externalButton)

    const { rerender } = render(<TestDialog isOpen={true} />)
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })

    expect(document.activeElement).not.toBe(externalButton)

    rerender(<TestDialog isOpen={false} />)

    expect(document.activeElement).toBe(externalButton)

    document.body.removeChild(externalButton)
  })
})
