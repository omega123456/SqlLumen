import { describe, it, expect, vi, beforeEach } from 'vitest'
import { applyHunkToOriginal } from '../../../../components/query-editor/diff-overlay-utils'
import type * as monaco from 'monaco-editor'
import { makeMonacoTextModel } from '../../../helpers/monaco-fakes'
import { setUpDiffOverlayTest } from './test-helpers'
import {
  REPLACE_FIRST_LINE_CHANGE,
  INSERT_AFTER_FIRST_LINE_CHANGE,
  DELETE_SECOND_LINE_CHANGE,
  REPLACE_FIRST_TWO_LINES_CHANGE,
  DELETE_ONLY_LINE_CHANGE,
} from './apply-hunk-to-original.fixtures'

beforeEach(() => {
  setUpDiffOverlayTest()
})

describe('applyHunkToOriginal', () => {
  function makeMockModel(content: string): {
    model: monaco.editor.ITextModel
    pushEditCalls: Array<{ range: unknown; text: string }>
  } {
    const lines = content.split('\n')
    const pushEditCalls: Array<{ range: unknown; text: string }> = []

    const model = makeMonacoTextModel(
      content,
      {},
      {
        getLineCount: vi.fn(() => lines.length),
        getLineMaxColumn: vi.fn((line: number) => (lines[line - 1]?.length ?? 0) + 1),
        getValueInRange: vi.fn((range: { startLineNumber: number; endLineNumber: number }) => {
          const start = range.startLineNumber - 1
          const end = range.endLineNumber
          return lines.slice(start, end).join('\n')
        }),
        pushEditOperations: vi.fn(
          (...args: [null, Array<{ range: unknown; text: string }>, () => null]) => {
            const edits = args[1]
            for (const edit of edits) {
              pushEditCalls.push({ range: edit.range, text: edit.text })
            }
            return null
          }
        ),
      }
    )

    return { model, pushEditCalls }
  }

  it('applies a replacement hunk (modified lines replace original lines)', () => {
    const original = makeMockModel('SELECT * FROM users')
    const modified = makeMockModel('SELECT id, name FROM users WHERE active = 1')

    applyHunkToOriginal(REPLACE_FIRST_LINE_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: 'SELECT id, name FROM users WHERE active = 1' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual([
      'SELECT id, name FROM users WHERE active = 1',
    ])
  })

  it('applies a pure insertion hunk (originalEndLineNumber === 0)', () => {
    const original = makeMockModel('line 1')
    const modified = makeMockModel('line 1\ninserted line')

    applyHunkToOriginal(INSERT_AFTER_FIRST_LINE_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: '\ninserted line' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual(['\ninserted line'])
  })

  it('applies a pure deletion hunk (modifiedEndLineNumber === 0)', () => {
    const original = makeMockModel('line 1\nline 2\nline 3')
    const modified = makeMockModel('line 1\nline 3')

    applyHunkToOriginal(DELETE_SECOND_LINE_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: '' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual([''])
  })

  it('handles multi-line replacement', () => {
    const original = makeMockModel('line 1\nline 2\nline 3')
    const modified = makeMockModel('new line A\nnew line B')

    applyHunkToOriginal(REPLACE_FIRST_TWO_LINES_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: 'new line A\nnew line B' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual(['new line A\nnew line B'])
  })

  it('handles insertion at end of file (originalStartLineNumber >= lineCount)', () => {
    const original = makeMockModel('only line')
    const modified = makeMockModel('only line\nappended line')

    applyHunkToOriginal(INSERT_AFTER_FIRST_LINE_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: '\nappended line' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual(['\nappended line'])
  })

  it('handles deletion of entire file content', () => {
    const original = makeMockModel('single line')
    const modified = makeMockModel('')

    applyHunkToOriginal(DELETE_ONLY_LINE_CHANGE, original.model, modified.model)

    expect(original.model.pushEditOperations).toHaveBeenCalledExactlyOnceWith(
      [],
      [expect.objectContaining({ text: '' })],
      expect.any(Function)
    )
    expect(original.pushEditCalls.map((call) => call.text)).toEqual([''])
  })
})
