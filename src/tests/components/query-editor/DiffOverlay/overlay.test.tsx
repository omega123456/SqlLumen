import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DiffOverlay } from '../../../../components/query-editor/DiffOverlay'
import { makeMonacoTextModel } from '../../../helpers/monaco-fakes'
import { reportLineChangesFromDiffEditor, setUpDiffOverlayTest } from './test-helpers'
import {
  DEFAULT_END_COLUMN,
  MODELS_PER_PAIR,
  MULTILINE_MODEL_LINE_COUNT,
  MODIFIED_HUNK_LINE,
  MODIFIED_LINE_MAX_COLUMN,
  DEFAULT_PROPS,
} from './test-constants'

beforeEach(() => {
  setUpDiffOverlayTest()
})

describe('DiffOverlay', () => {
  it('renders with data-testid="diff-overlay"', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    expect(screen.getByTestId('diff-overlay')).toBeInTheDocument()
  })

  it('shows "Review changes" header text', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    expect(screen.getByText('Review changes')).toBeInTheDocument()
  })

  it('renders the mock diff editor', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    const diffEditor = screen.getByTestId('mock-diff-editor')
    expect(diffEditor).toBeInTheDocument()
  })

  it('calls onMount to set up manual models', async () => {
    const { unmount } = render(<DiffOverlay {...DEFAULT_PROPS} />)
    // Wait for the mock onMount to fire (setTimeout(0) in mock)
    await waitFor(() => {
      expect(screen.getByTestId('mock-diff-editor')).toBeInTheDocument()
    })
    // Unmount should not throw — models are cleaned up safely
    unmount()
  })

  it('calls onAccept with proposedSql when Accept All is clicked (no hunks accepted)', async () => {
    const user = userEvent.setup()
    render(<DiffOverlay {...DEFAULT_PROPS} />)

    await user.click(screen.getByTestId('diff-accept-all-button'))
    expect(DEFAULT_PROPS.onAccept).toHaveBeenCalledExactlyOnceWith(DEFAULT_PROPS.proposedSql)
  })

  it('calls onReject when Reject All button is clicked', async () => {
    const user = userEvent.setup()
    render(<DiffOverlay {...DEFAULT_PROPS} />)

    await user.click(screen.getByTestId('diff-reject-button'))
    expect(DEFAULT_PROPS.onReject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: 'click' })
    )
  })

  it('labels the Accept All button', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    const acceptButton = screen.getByTestId('diff-accept-all-button')
    expect(acceptButton).toHaveTextContent('Accept all')
  })

  it('labels the Reject All button', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    const rejectButton = screen.getByTestId('diff-reject-button')
    expect(rejectButton).toHaveTextContent('Reject all')
  })

  it('renders Accept All, Reject All, and Close buttons', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    expect(screen.getByTestId('diff-accept-all-button')).toBeInTheDocument()
    expect(screen.getByTestId('diff-reject-button')).toBeInTheDocument()
    expect(screen.getByTestId('diff-close-button')).toBeInTheDocument()
  })

  it('calls onReject when Close is clicked and no hunks were accepted', async () => {
    const user = userEvent.setup()
    render(<DiffOverlay {...DEFAULT_PROPS} />)

    await user.click(screen.getByTestId('diff-close-button'))
    expect(DEFAULT_PROPS.onReject).toHaveBeenCalledExactlyOnceWith()
    expect(DEFAULT_PROPS.onAccept).not.toHaveBeenCalled()
  })

  it('unmounts cleanly without TextModel disposal crash', async () => {
    const { unmount } = render(<DiffOverlay {...DEFAULT_PROPS} />)
    // Allow onMount to fire
    await waitFor(() => {
      expect(screen.getByTestId('mock-diff-editor')).toBeInTheDocument()
    })
    // Should not throw "TextModel got disposed before DiffEditorWidget model got reset"
    expect(() => unmount()).not.toThrow()
  })

  it('updates model content when proposedSql prop changes (rerender)', async () => {
    const monacoMod = await import('monaco-editor')
    const createModelMock = vi.mocked(monacoMod.editor.createModel)

    // Track setValue calls on every model created via createModel.
    // The mock DiffEditor re-fires onMount on each render, so handleMount
    // may be called more than once, each time creating a fresh pair of
    // models.  We track the *latest* pair so we can assert the useEffect
    // called setValue on the models that are current at rerender time.
    const originalSetValue = vi.fn()
    const modifiedSetValue = vi.fn()
    let callIndex = 0

    createModelMock.mockImplementation(() =>
      makeMonacoTextModel(
        '',
        {},
        {
          dispose: vi.fn(),
          getValue: vi.fn(() => ''),
          setValue: callIndex++ % MODELS_PER_PAIR === 0 ? originalSetValue : modifiedSetValue,
        }
      )
    )

    const { rerender } = render(
      <DiffOverlay {...DEFAULT_PROPS} originalSql="SELECT 1" proposedSql="SELECT 2" />
    )

    await waitFor(() => {
      expect(createModelMock).toHaveBeenCalledWith('SELECT 2', 'sql')
    })

    // Clear any setValue calls from mount-time effects
    originalSetValue.mockClear()
    modifiedSetValue.mockClear()

    // Rerender with new proposedSql
    rerender(<DiffOverlay {...DEFAULT_PROPS} originalSql="SELECT 1" proposedSql="SELECT 3" />)

    // The useEffect should call setValue on both models after the rerender.
    // The mock DiffEditor also re-fires onMount (setTimeout(0)), so we
    // need to wait for all async effects to settle.
    await waitFor(() => {
      expect(modifiedSetValue).toHaveBeenCalledWith('SELECT 3')
      expect(originalSetValue).toHaveBeenCalledWith('SELECT 1')
    })

    // Restore the default createModel mock for other tests
    createModelMock.mockRestore()
  })

  it('does not render per-hunk Accept controls when no line changes exist', () => {
    render(<DiffOverlay {...DEFAULT_PROPS} />)
    expect(screen.queryByTestId('hunk-accept-inline-0')).not.toBeInTheDocument()
  })

  it.each(['diff-close-button', 'diff-accept-all-button'])(
    'after per-hunk accept, %s applies merged orig model to onAccept',
    async (finishButtonTestId) => {
      const monacoMod = await import('monaco-editor')
      const createModelMock = vi.mocked(monacoMod.editor.createModel)
      const mockGetValue = vi.fn(() => 'MERGED SQL')
      const mockPushEditOperations = vi.fn()

      createModelMock.mockImplementation(() =>
        makeMonacoTextModel(
          '',
          {},
          {
            dispose: vi.fn(),
            getValue: mockGetValue,
            setValue: vi.fn(),
            getLineCount: vi.fn(() => 1),
            getLineMaxColumn: vi.fn(() => DEFAULT_END_COLUMN),
            getValueInRange: vi.fn(() => 'some text'),
            pushEditOperations: mockPushEditOperations,
          }
        )
      )

      const restoreDiffEditor = await reportLineChangesFromDiffEditor([
        {
          originalStartLineNumber: 1,
          originalEndLineNumber: 1,
          modifiedStartLineNumber: 1,
          modifiedEndLineNumber: 1,
          charChanges: undefined,
        },
      ])

      const user = userEvent.setup()
      render(<DiffOverlay {...DEFAULT_PROPS} />)

      await waitFor(() => {
        expect(screen.getByTestId('hunk-accept-inline-0')).toBeInTheDocument()
      })

      const hunkButton = screen.getByTestId('hunk-accept-inline-0')
      expect(hunkButton).toBeInTheDocument()
      await user.click(hunkButton)

      expect(mockPushEditOperations).toHaveBeenCalled()

      await user.click(screen.getByTestId(finishButtonTestId))
      expect(DEFAULT_PROPS.onAccept).toHaveBeenCalledExactlyOnceWith('MERGED SQL')
      expect(DEFAULT_PROPS.onReject).not.toHaveBeenCalled()

      restoreDiffEditor()
      createModelMock.mockRestore()
    }
  )

  it('renders per-hunk Accept for a modified line within model line count', async () => {
    const monacoMod = await import('monaco-editor')
    const createModelMock = vi.mocked(monacoMod.editor.createModel)

    createModelMock.mockImplementation(() =>
      makeMonacoTextModel(
        '',
        {},
        {
          dispose: vi.fn(),
          getValue: vi.fn(() => ''),
          setValue: vi.fn(),
          getLineCount: vi.fn(() => MULTILINE_MODEL_LINE_COUNT),
          getLineMaxColumn: vi.fn((line: number) =>
            line === MODIFIED_HUNK_LINE ? MODIFIED_LINE_MAX_COLUMN : DEFAULT_END_COLUMN
          ),
          getValueInRange: vi.fn(() => ''),
          pushEditOperations: vi.fn(),
        }
      )
    )

    const restoreDiffEditor = await reportLineChangesFromDiffEditor([
      {
        originalStartLineNumber: 1,
        originalEndLineNumber: 1,
        modifiedStartLineNumber: MODIFIED_HUNK_LINE,
        modifiedEndLineNumber: MODIFIED_HUNK_LINE,
        charChanges: undefined,
      },
    ])

    render(<DiffOverlay {...DEFAULT_PROPS} />)

    await waitFor(() => {
      expect(screen.getByTestId('hunk-accept-inline-0')).toBeInTheDocument()
    })
    expect(screen.getByTestId('hunk-accept-inline-0')).toHaveTextContent('Accept')

    restoreDiffEditor()
    createModelMock.mockRestore()
  })
})
