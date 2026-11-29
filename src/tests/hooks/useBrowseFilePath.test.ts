import { describe, expect, it } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useBrowseFilePath } from '../../hooks/useBrowseFilePath'
import { ipc } from '../ipc-mock'

const DIALOG_SOURCE = 'test-dialog'
const SAVE_DIALOG_COMMAND = 'plugin:dialog|save'
const TYPED_FILE_PATH = '/tmp/typed.sql'
const CHOSEN_FILE_PATH = '/tmp/chosen.sql'
const KEPT_FILE_PATH = '/tmp/kept.sql'
const SAVE_REQUEST = { defaultPath: 'dump.sql', filterName: 'SQL files', extension: 'sql' }

describe('useBrowseFilePath', () => {
  it('starts with an empty path that can be typed', () => {
    const { result } = renderHook(() => useBrowseFilePath(DIALOG_SOURCE))

    expect(result.current.filePath).toBe('')

    act(() => result.current.setFilePath(TYPED_FILE_PATH))

    expect(result.current.filePath).toBe(TYPED_FILE_PATH)
  })

  it('stores the path chosen in the save dialog', async () => {
    ipc.override(SAVE_DIALOG_COMMAND, () => CHOSEN_FILE_PATH)
    const { result } = renderHook(() => useBrowseFilePath(DIALOG_SOURCE))

    await act(async () => {
      await result.current.browseForFilePath(SAVE_REQUEST)
    })

    expect(result.current.filePath).toBe(CHOSEN_FILE_PATH)
    expect(ipc.calls(SAVE_DIALOG_COMMAND)).toEqual([
      {
        options: {
          defaultPath: SAVE_REQUEST.defaultPath,
          filters: [{ name: SAVE_REQUEST.filterName, extensions: [SAVE_REQUEST.extension] }],
        },
      },
    ])
  })

  it('keeps the current path when the dialog is dismissed', async () => {
    const { result } = renderHook(() => useBrowseFilePath(DIALOG_SOURCE))
    act(() => result.current.setFilePath(KEPT_FILE_PATH))

    await act(async () => {
      await result.current.browseForFilePath(SAVE_REQUEST)
    })

    expect(result.current.filePath).toBe(KEPT_FILE_PATH)
  })

  it('logs when the save dialog is unavailable', async () => {
    ipc.override(SAVE_DIALOG_COMMAND, () => {
      throw new Error('no dialog')
    })
    const { result } = renderHook(() => useBrowseFilePath(DIALOG_SOURCE))

    await act(async () => {
      await result.current.browseForFilePath(SAVE_REQUEST)
    })

    expect(ipc.payloads('log_frontend')).toContainEqual({
      level: 'info',
      message: expect.stringContaining('[test-dialog] Save dialog unavailable:'),
    })
  })
})
