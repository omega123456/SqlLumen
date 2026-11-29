import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import type { FormEvent } from 'react'
import { useFormSubmit } from '../../hooks/useFormSubmit'

function buildSubmitEvent(): FormEvent<HTMLFormElement> {
  const form = document.createElement('form')
  const nativeEvent = new Event('submit', { cancelable: true })
  return {
    currentTarget: form,
    target: form,
    nativeEvent: nativeEvent,
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>
}

describe('useFormSubmit', () => {
  it('prevents the native submit and runs the handler', () => {
    const submit = vi.fn()
    const { result } = renderHook(() => useFormSubmit(submit))
    const submitEvent = buildSubmitEvent()

    result.current(submitEvent)

    expect(submitEvent.preventDefault).toHaveBeenCalledExactlyOnceWith()
    expect(submit).toHaveBeenCalledExactlyOnceWith()
  })
})
