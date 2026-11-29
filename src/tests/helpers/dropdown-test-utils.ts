import { expect } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { requireDefined } from './assertion-utils'

export function isDropdownOpen(trigger: HTMLElement): boolean {
  return trigger.getAttribute('aria-expanded') === 'true'
}

export function openDropdown(trigger: HTMLElement): void {
  if (isDropdownOpen(trigger)) return
  fireEvent.click(trigger)
}

export async function openListbox(triggerTestId: string): Promise<HTMLElement> {
  let listbox: HTMLElement | null = null
  await waitFor(() => {
    const trigger = screen.getByTestId(triggerTestId)
    openDropdown(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const listboxId = trigger.getAttribute('aria-controls')
    listbox = listboxId ? document.getElementById(listboxId) : null
    expect(listbox).not.toBeNull()
  })
  return requireDefined<HTMLElement>(listbox, `listbox for ${triggerTestId}`)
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

export async function pickDropdownOptionByName(
  triggerTestId: string,
  name: RegExp | string
): Promise<void> {
  const trigger = screen.getByTestId(triggerTestId)
  // jsdom drops Dropdown focus across awaits, so open and click inside one waitFor tick.
  await waitFor(() => {
    openDropdown(trigger)
    const listboxId = trigger.getAttribute('aria-controls')
    const listbox = requireDefined(
      listboxId ? document.getElementById(listboxId) : null,
      `listbox for ${triggerTestId}`
    )
    fireEvent.click(within(listbox).getByRole('option', { name: name }))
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
