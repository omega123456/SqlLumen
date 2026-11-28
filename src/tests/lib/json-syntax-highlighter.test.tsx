import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { JsonSyntaxHighlighter } from '../../lib/json-syntax-highlighter'

function renderHighlighted(json: string) {
  render(<pre data-testid="json">{JsonSyntaxHighlighter.highlightJson(json)}</pre>)
  return screen.getByTestId('json')
}

describe('JsonSyntaxHighlighter', () => {
  it('highlights keys, strings, numbers, booleans, nulls, and punctuation', () => {
    const container = renderHighlighted('{"name":"Ada","age":42,"active":true,"meta":null}')

    expect(container.querySelector('[data-token="key"]')?.textContent).toBe('"name"')
    expect(container.querySelector('[data-token="string"]')?.textContent).toBe('"Ada"')
    expect(container.querySelector('[data-token="number"]')?.textContent).toBe('42')
    expect(container.querySelector('[data-token="boolean"]')?.textContent).toBe('true')
    expect(container.querySelector('[data-token="null"]')?.textContent).toBe('null')
    const punctuation = Array.from(container.querySelectorAll('[data-token="punctuation"]'))
    expect(punctuation.map((token) => token.textContent)).toEqual([
      '{',
      ':',
      ',',
      ':',
      ',',
      ':',
      ',',
      ':',
      '}',
    ])
  })

  it('preserves unmatched whitespace and newlines', () => {
    const container = renderHighlighted('{\n  "items": [1, 2]\n}')
    expect(container.textContent).toBe('{\n  "items": [1, 2]\n}')
  })
})
