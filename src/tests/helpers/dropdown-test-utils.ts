import { expect } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'

export function isDropdownOpen(trigger: HTMLElement): boolean {
  return trigger.getAttribute('aria-expanded') === 'true'
}

export function openDropdown(trigger: HTMLElement): void {
  if (isDropdownOpen(trigger)) return
  fireEvent.click(trigger)
}

export async function openListbox(triggerTestId: string): Promise<HTMLElement> {
  const trigger = screen.getByTestId(triggerTestId)
  await waitFor(() => {
    openDropdown(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
  })
  return trigger
}

export async function pickDropdownOption(
  triggerTestId: string,
  optionValue: string
): Promise<void> {
  const trigger = screen.getByTestId(triggerTestId)
  const optionTestId = `${triggerTestId}-option-${optionValue}`
  // jsdom drops Dropdown focus across awaits, so open and click inside one waitFor tick.
  await waitFor(() => {
    openDropdown(trigger)
    fireEvent.click(screen.getByTestId(optionTestId))
  })
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
}

export async function withOpenDropdown(triggerTestId: string, run: () => void): Promise<void> {
  const trigger = screen.getByTestId(triggerTestId)
  await waitFor(() => {
    openDropdown(trigger)
    run()
  })
  if (isDropdownOpen(trigger)) {
    fireEvent.click(trigger)
  }
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
}
