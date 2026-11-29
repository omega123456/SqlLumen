import { describe, it, expect, vi } from 'vitest'
import type * as MonacoType from 'monaco-editor'
import {
  bindCaretOccurrenceHighlight,
  otherOccurrenceRanges,
} from '../../../../components/query-editor/monaco-editor-wrapper/caret-occurrence-highlight'
import type { StandaloneEditor } from '../../../../components/query-editor/monaco-editor-wrapper/editor-store-bindings'
import {
  CARET_AFTER_COMMA_SPAN,
  CARET_INSIDE_ID_SPAN,
  EXPECTED_ID_OCCURRENCE_RANGE,
  EXPECTED_NAME_OCCURRENCE_RANGE,
  HIGHLIGHT_SQL_LINES,
  MULTI_LINE_SELECTION_SPAN,
  NAME_DOUBLE_CLICKED_SPAN,
  SELECTION_PAST_ID_SPAN,
  type CaretSelectionSpan,
} from './caret-occurrence-highlight.expected'

const WORD_PATTERN = /\w+/g
const WORD_SEPARATORS = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?'

function wordsOnLine(text: string, lineNumber: number) {
  return [...text.matchAll(WORD_PATTERN)].map((match) => ({
    word: match[0],
    startColumn: match.index + 1,
    endColumn: match.index + 1 + match[0].length,
    lineNumber: lineNumber,
  }))
}

function createModel(lines: string[]): MonacoType.editor.ITextModel {
  const words = lines.flatMap((text, index) => wordsOnLine(text, index + 1))
  const model = {
    getWordAtPosition: (position: MonacoType.IPosition) =>
      words.find(
        (word) =>
          word.lineNumber === position.lineNumber &&
          word.startColumn <= position.column &&
          position.column <= word.endColumn
      ) ?? null,
    findMatches: (searchString: string) =>
      words
        .filter((word) => word.word === searchString)
        .map((word) => ({
          range: {
            startLineNumber: word.lineNumber,
            startColumn: word.startColumn,
            endLineNumber: word.lineNumber,
            endColumn: word.endColumn,
          },
        })),
  }
  return model as unknown as MonacoType.editor.ITextModel
}

function createSelection(span: CaretSelectionSpan): MonacoType.Selection {
  const endLine = span.endLine ?? span.line
  const selection = {
    startLineNumber: span.line,
    startColumn: span.startColumn,
    endLineNumber: endLine,
    endColumn: span.endColumn,
    getPosition: () => ({ lineNumber: endLine, column: span.endColumn }),
  }
  return selection as unknown as MonacoType.Selection
}

describe('otherOccurrenceRanges', () => {
  const model = createModel(HIGHLIGHT_SQL_LINES)

  it('marks the other occurrences of the word under the caret but not the caret word', () => {
    const caretInsideId = createSelection(CARET_INSIDE_ID_SPAN)
    expect(otherOccurrenceRanges(model, caretInsideId, WORD_SEPARATORS)).toEqual([
      EXPECTED_ID_OCCURRENCE_RANGE,
    ])

    const nameDoubleClicked = createSelection(NAME_DOUBLE_CLICKED_SPAN)
    expect(otherOccurrenceRanges(model, nameDoubleClicked, WORD_SEPARATORS)).toEqual([
      EXPECTED_NAME_OCCURRENCE_RANGE,
    ])
  })

  it('marks nothing when the caret is not on a word', () => {
    const caretAfterComma = createSelection(CARET_AFTER_COMMA_SPAN)
    expect(otherOccurrenceRanges(model, caretAfterComma, WORD_SEPARATORS)).toEqual([])
  })

  it('marks nothing when the selection reaches past one word or across lines', () => {
    const selectionPastId = createSelection(SELECTION_PAST_ID_SPAN)
    expect(otherOccurrenceRanges(model, selectionPastId, WORD_SEPARATORS)).toEqual([])

    const multiLineSelection = createSelection(MULTI_LINE_SELECTION_SPAN)
    expect(otherOccurrenceRanges(model, multiLineSelection, WORD_SEPARATORS)).toEqual([])
  })
})

describe('bindCaretOccurrenceHighlight', () => {
  function createEditor(model: MonacoType.editor.ITextModel | null) {
    const decorations = {
      set: vi.fn<(entries: Array<{ range: MonacoType.IRange }>) => void>(),
      clear: vi.fn(),
    }
    const listeners: Array<() => void> = []
    const register = (listener: () => void) => {
      listeners.push(listener)
      return { dispose: vi.fn() }
    }
    const editor = {
      createDecorationsCollection: () => decorations,
      onDidChangeCursorSelection: register,
      onDidChangeModelContent: register,
      getModel: () => model,
      getSelection: () => createSelection(CARET_INSIDE_ID_SPAN),
      getOption: () => WORD_SEPARATORS,
    }
    return {
      editor: editor as unknown as StandaloneEditor,
      decorations: decorations,
      listeners: listeners,
    }
  }

  const monacoInstance = {
    editor: { EditorOption: { wordSeparators: 0 } },
  } as unknown as typeof MonacoType

  it('redraws the decorations on caret and content changes and clears them on dispose', () => {
    const { editor, decorations, listeners } = createEditor(createModel(HIGHLIGHT_SQL_LINES))
    const disposables = bindCaretOccurrenceHighlight(editor, monacoInstance)

    listeners.forEach((listener) => listener())
    const expectedRanges = [EXPECTED_ID_OCCURRENCE_RANGE]
    expect(
      decorations.set.mock.calls.map(([entries]) => entries.map((decoration) => decoration.range))
    ).toEqual(listeners.map(() => expectedRanges))

    disposables.forEach((disposable) => disposable.dispose())
    expect(decorations.clear).toHaveBeenCalledExactlyOnceWith()
  })

  it('draws nothing while the editor has no model', () => {
    const { editor, decorations, listeners } = createEditor(null)
    bindCaretOccurrenceHighlight(editor, monacoInstance)

    listeners[0]()
    expect(decorations.set).toHaveBeenCalledWith([])
  })
})
