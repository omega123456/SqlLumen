import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

import { ipc } from '../ipc-mock'
import {
  useToastStore,
  _resetToastTimeoutsForTests,
  SUCCESS_TOAST_DURATION_MS,
  UNTIL_DISMISSED,
  WARNING_ERROR_TOAST_DURATION_MS,
} from '../../stores/toast-store'

const CUSTOM_ERROR_DURATION_MS = 3_000
const CUSTOM_WARNING_DURATION_MS = 4_000
const DISMISS_DURATION_MS = 5_000
const PAST_DISMISS_MS = 10_000
const BEFORE_AUTO_DISMISS_MS = 2_999
const LONG_ELAPSED_MS = 60_000
const OVER_CAP_TOAST_COUNT = 6

describe('useToastStore', () => {
  beforeEach(() => {
    _resetToastTimeoutsForTests()
    useToastStore.setState({ toasts: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetToastTimeoutsForTests()
  })

  it('starts empty', () => {
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('showSuccess appends a toast with default short duration', () => {
    useToastStore.getState().showSuccess('Saved', 'Details')
    const { toasts } = useToastStore.getState()
    expect(toasts).toEqual([
      {
        id: expect.any(String),
        variant: 'success',
        title: 'Saved',
        message: 'Details',
        durationMs: SUCCESS_TOAST_DURATION_MS,
      },
    ])
  })

  it('showError appends with default long duration', () => {
    useToastStore.getState().showError('Oops')
    const { toasts } = useToastStore.getState()
    expect(toasts[0].durationMs).toBe(WARNING_ERROR_TOAST_DURATION_MS)
  })

  it('showWarning appends with default long duration', () => {
    useToastStore.getState().showWarning('Heads up', 'Details')
    const { toasts } = useToastStore.getState()
    expect(toasts[0].variant).toBe('warning')
    expect(toasts[0].durationMs).toBe(WARNING_ERROR_TOAST_DURATION_MS)
  })

  it('showError logs at error level with the title and optional message', async () => {
    useToastStore.getState().showError('Title', 'Body')
    useToastStore.getState().showError('Only')
    await Promise.resolve()
    expect(ipc.payloads('log_frontend')).toEqual(
      expect.arrayContaining([
        { level: 'error', message: 'Title: Body' },
        { level: 'error', message: 'Only' },
      ])
    )
  })

  it('showWarning logs at warn level with the title and optional message', async () => {
    useToastStore.getState().showWarning('Title', 'Body')
    useToastStore.getState().showWarning('Only')
    await Promise.resolve()
    expect(ipc.payloads('log_frontend')).toEqual(
      expect.arrayContaining([
        { level: 'warn', message: 'Title: Body' },
        { level: 'warn', message: 'Only' },
      ])
    )
  })

  it('error and warning accept duration override', () => {
    useToastStore.getState().showError('e', undefined, CUSTOM_ERROR_DURATION_MS)
    useToastStore.getState().showWarning('w', undefined, CUSTOM_WARNING_DURATION_MS)
    const { toasts } = useToastStore.getState()
    expect(toasts.find((toast) => toast.title === 'e')?.durationMs).toBe(CUSTOM_ERROR_DURATION_MS)
    expect(toasts.find((toast) => toast.title === 'w')?.durationMs).toBe(CUSTOM_WARNING_DURATION_MS)
  })

  it('dismiss removes a toast', () => {
    const id = useToastStore.getState().showError('Oops')
    expect(useToastStore.getState().toasts).toEqual([
      expect.objectContaining({ id: id, variant: 'error', title: 'Oops' }),
    ])
    useToastStore.getState().dismiss(id)
    expect(useToastStore.getState().toasts).toEqual([])
  })

  it('caps visible toasts at 5 (drops oldest)', () => {
    for (let index = 0; index < OVER_CAP_TOAST_COUNT; index++) {
      useToastStore.getState().showWarning(`msg-${index}`)
    }
    const { toasts } = useToastStore.getState()
    expect(toasts.map((toast) => toast.title)).toEqual([
      'msg-1',
      'msg-2',
      'msg-3',
      'msg-4',
      'msg-5',
    ])
  })

  it('auto-dismisses after duration and keeps an until-dismissed toast', () => {
    vi.useFakeTimers()
    useToastStore.getState().showSuccess('x', undefined, CUSTOM_ERROR_DURATION_MS)
    useToastStore.getState().showWarning('stays', undefined, UNTIL_DISMISSED)
    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(['x', 'stays'])
    vi.advanceTimersByTime(BEFORE_AUTO_DISMISS_MS)
    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(['x', 'stays'])
    vi.advanceTimersByTime(LONG_ELAPSED_MS)
    expect(useToastStore.getState().toasts.map((toast) => toast.title)).toEqual(['stays'])
  })

  it('dismiss clears pending auto-dismiss', () => {
    vi.useFakeTimers()
    const id = useToastStore.getState().showSuccess('x', undefined, DISMISS_DURATION_MS)
    useToastStore.getState().dismiss(id)
    vi.advanceTimersByTime(PAST_DISMISS_MS)
    expect(useToastStore.getState().toasts).toEqual([])
  })
})
