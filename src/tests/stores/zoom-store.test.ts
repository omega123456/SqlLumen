import { waitFor } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { useZoomStore, ZOOM_LEVELS } from '../../stores/zoom-store'

const WEBVIEW_ZOOM_COMMAND = 'plugin:webview|set_webview_zoom'
const ZOOM_SETTING_KEY = 'appearance.zoom'
const SET_SETTING_COMMAND = 'set_setting'
const DEFAULT_ZOOM_PERCENT = 100
const ZOOM_90_PERCENT = 90
const ZOOM_110_PERCENT = 110
const ZOOM_125_PERCENT = 125
const ZOOM_150_PERCENT = 150
const ZOOM_175_PERCENT = 175
const ZOOM_90_FACTOR = 0.9
const ZOOM_110_FACTOR = 1.1
const ZOOM_125_FACTOR = 1.25
const ZOOM_150_FACTOR = 1.5

beforeEach(() => {
  useZoomStore.setState({
    zoomLevel: DEFAULT_ZOOM_PERCENT,
    previewSnapshot: null,
  })
})

function appliedZoom(): unknown {
  const calls = ipc.calls(WEBVIEW_ZOOM_COMMAND)
  return calls[calls.length - 1]
}

describe('zoom-store', () => {
  describe('initialize', () => {
    it('reads saved setting and applies it', async () => {
      ipc.override('get_setting', () => String(ZOOM_125_PERCENT))
      await useZoomStore.getState().initialize()
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_125_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: ZOOM_125_FACTOR })
    })

    it('falls back to 100 when setting is null', async () => {
      ipc.override('get_setting', () => null)
      await useZoomStore.getState().initialize()
      expect(useZoomStore.getState().zoomLevel).toBe(DEFAULT_ZOOM_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: 1 })
    })

    it('falls back to 100 on IPC error', async () => {
      ipc.override('get_setting', () => {
        throw new Error('IPC error')
      })
      await useZoomStore.getState().initialize()
      expect(useZoomStore.getState().zoomLevel).toBe(DEFAULT_ZOOM_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: 1 })
    })
  })

  it('logs instead of throwing when the webview zoom cannot be applied', async () => {
    ipc.override(WEBVIEW_ZOOM_COMMAND, () => {
      throw new Error('denied')
    })
    useZoomStore.getState().previewZoom(ZOOM_125_PERCENT)
    expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_125_PERCENT)
    await waitFor(() =>
      expect(
        ipc
          .payloads<{ message?: string }>('log_frontend')
          .some((call) => String(call.message ?? '').includes('denied'))
      ).toBe(true)
    )
  })

  describe('setZoom', () => {
    it('applies zoom to DOM and persists', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      await useZoomStore.getState().setZoom(ZOOM_125_PERCENT)
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_125_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: ZOOM_125_FACTOR })
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([
        { key: ZOOM_SETTING_KEY, value: String(ZOOM_125_PERCENT) },
      ])
    })
  })

  describe('previewZoom / revertPreview', () => {
    it('previews without persisting and reverts correctly', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      useZoomStore.setState({ zoomLevel: DEFAULT_ZOOM_PERCENT })

      useZoomStore.getState().previewZoom(ZOOM_150_PERCENT)
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_150_PERCENT)
      expect(useZoomStore.getState().previewSnapshot).toBe(DEFAULT_ZOOM_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: ZOOM_150_FACTOR })
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([])

      useZoomStore.getState().previewZoom(ZOOM_175_PERCENT)
      expect(useZoomStore.getState().previewSnapshot).toBe(DEFAULT_ZOOM_PERCENT)
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_175_PERCENT)

      useZoomStore.getState().revertPreview()
      expect(useZoomStore.getState().zoomLevel).toBe(DEFAULT_ZOOM_PERCENT)
      expect(useZoomStore.getState().previewSnapshot).toBeNull()
      expect(appliedZoom()).toEqual({ label: 'main', value: 1 })
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([])
    })
  })

  describe('zoomIn', () => {
    it('revertPreview is no-op when no snapshot', () => {
      useZoomStore.getState().revertPreview()
      expect(useZoomStore.getState().zoomLevel).toBe(DEFAULT_ZOOM_PERCENT)
    })

    it('steps to next higher level', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      useZoomStore.setState({ zoomLevel: DEFAULT_ZOOM_PERCENT })
      await useZoomStore.getState().zoomIn()
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_110_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: ZOOM_110_FACTOR })
    })
  })

  describe('zoomOut', () => {
    it('no-op at max level', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      const max = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]
      useZoomStore.setState({ zoomLevel: max })
      await useZoomStore.getState().zoomIn()
      expect(useZoomStore.getState().zoomLevel).toBe(max)
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([])
    })

    it('steps to next lower level', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      useZoomStore.setState({ zoomLevel: DEFAULT_ZOOM_PERCENT })
      await useZoomStore.getState().zoomOut()
      expect(useZoomStore.getState().zoomLevel).toBe(ZOOM_90_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: ZOOM_90_FACTOR })
    })
  })

  describe('resetZoom', () => {
    it('no-op at min level', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      const min = ZOOM_LEVELS[0]
      useZoomStore.setState({ zoomLevel: min })
      await useZoomStore.getState().zoomOut()
      expect(useZoomStore.getState().zoomLevel).toBe(min)
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([])
    })

    it('resets to 100 and persists', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      useZoomStore.setState({ zoomLevel: ZOOM_150_PERCENT })
      await useZoomStore.getState().resetZoom()
      expect(useZoomStore.getState().zoomLevel).toBe(DEFAULT_ZOOM_PERCENT)
      expect(appliedZoom()).toEqual({ label: 'main', value: 1 })
      expect(ipc.payloads(SET_SETTING_COMMAND)).toEqual([
        { key: ZOOM_SETTING_KEY, value: String(DEFAULT_ZOOM_PERCENT) },
      ])
    })
  })

  describe('stepping through levels', () => {
    it('steps through all levels in order via zoomIn', async () => {
      ipc.override(SET_SETTING_COMMAND, () => null)
      useZoomStore.setState({ zoomLevel: ZOOM_LEVELS[0] })
      const visited: number[] = [ZOOM_LEVELS[0]]
      for (let levelIndex = 1; levelIndex < ZOOM_LEVELS.length; levelIndex++) {
        await useZoomStore.getState().zoomIn()
        visited.push(useZoomStore.getState().zoomLevel)
      }
      expect(visited).toEqual([...ZOOM_LEVELS])
    })
  })
})
