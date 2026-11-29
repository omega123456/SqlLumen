import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProcessListGridView } from '../../../components/processlist/ProcessListGridView'
import { useProcessListStore } from '../../../stores/processlist-store'
import type { ProcessRow } from '../../../lib/processlist-commands'
import * as CanvasBaseGridViewModule from '../../../components/shared/glide/CanvasBaseGridView'
import { findGlideScroller, GLIDE_SCROLLER_CLASS } from '../../../components/shared/glide/glide-dom'
import * as InfoCellPopoverModule from '../../../components/processlist/InfoCellPopover'
import { lastGridProps } from '../../helpers/component-stub-utils'
import { defineScrollMetric, domRect, replaceModuleExport } from '../../helpers/dom-test-utils'

type CanvasGridProps = React.ComponentPropsWithoutRef<
  typeof CanvasBaseGridViewModule.CanvasBaseGridView
>
type CanvasGridRef = React.ComponentRef<typeof CanvasBaseGridViewModule.CanvasBaseGridView>

const mockCanvasBaseGridView = vi.fn(
  (props: CanvasGridProps & { ref?: React.Ref<CanvasGridRef> }) => (
    <div data-testid="mock-canvas-grid" data-row-count={props.rows?.length ?? 0} />
  )
)

const rows: ProcessRow[] = [
  {
    id: 2,
    user: 'bob',
    host: 'h2',
    db: 'app',
    command: 'Query',
    time: 4,
    state: 'run',
    info: 'SELECT 2',
  },
  { id: 1, user: 'ada', host: 'h1', db: null, command: 'Sleep', time: 9, state: null, info: '' },
]

describe('ProcessListGridView', () => {
  beforeEach(() => {
    mockCanvasBaseGridView.mockClear()

    replaceModuleExport(
      CanvasBaseGridViewModule,
      'CanvasBaseGridView',
      React.forwardRef<CanvasGridRef, CanvasGridProps>((props, ref) =>
        mockCanvasBaseGridView({ ...props, ref })
      )
    )

    vi.spyOn(InfoCellPopoverModule, 'InfoCellPopover').mockImplementation(
      ({ sql }: { sql: string | null }) =>
        sql ? <div data-testid="info-popover">{sql}</div> : null
    )

    act(() => {
      useProcessListStore.setState({
        rowsByConnection: { c1: rows },
        selectedIdsByConnection: {},
        excludeIdleConnectionsByConnection: { c1: false },
        sortColumnByConnection: {},
      })
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders processes and passes showInfoColumn', () => {
    render(<ProcessListGridView connectionId="c1" />)
    expect(screen.getByTestId('mock-canvas-grid')).toHaveAttribute('data-row-count', '2')
    const props = lastGridProps<{
      showInfoColumn: boolean
      testId: string
      rowMarkers: string
      prefixColumns: { key: string; name: string; cellKind: string }[]
    }>(mockCanvasBaseGridView)
    expect(props).toEqual(
      expect.objectContaining({
        showInfoColumn: true,
        testId: 'processlist-grid-view',
        rowMarkers: 'none',
      })
    )
    expect(props.prefixColumns[0]).toEqual(
      expect.objectContaining({ key: '__processlistSelected', name: '', cellKind: 'checkbox' })
    )
  })

  it('handles an empty process list', () => {
    act(() => useProcessListStore.setState({ rowsByConnection: { c1: [] } }))
    render(<ProcessListGridView connectionId="c1" />)
    expect(screen.getByTestId('mock-canvas-grid')).toHaveAttribute('data-row-count', '0')
  })

  it('sorts and filters processes from store state', () => {
    act(() => {
      useProcessListStore.setState({
        excludeIdleConnectionsByConnection: { c1: true },
        sortColumnByConnection: { c1: { columnKey: 'time', direction: 'DESC' } },
      })
    })
    render(<ProcessListGridView connectionId="c1" />)
    const props = lastGridProps<{ rows: ProcessRow[] }>(mockCanvasBaseGridView)
    expect(props.rows.map((row) => row.id)).toEqual([2])
  })

  it('updates sort and selected process ids through grid callbacks', () => {
    render(<ProcessListGridView connectionId="c1" />)
    type GridCallbacks = {
      onSortChange: (column: string | null, direction: 'ASC' | 'DESC' | null) => void
      onInfoCellClick: (row: Record<string, unknown>, rect: DOMRect) => void
      onCellValueChange: (rowIdx: number, columnKey: string, value: unknown) => void
    }
    let props = lastGridProps<GridCallbacks>(mockCanvasBaseGridView)
    act(() => props.onSortChange('user', 'ASC'))
    expect(useProcessListStore.getState().sortColumnByConnection.c1).toEqual({
      columnKey: 'user',
      direction: 'ASC',
    })
    act(() => props.onCellValueChange(0, '__processlistSelected', true))
    expect([...useProcessListStore.getState().selectedIdsByConnection.c1]).toEqual([2])
    props = lastGridProps<GridCallbacks>(mockCanvasBaseGridView)
    act(() => props.onInfoCellClick({ info: 'SELECT 1' }, new DOMRect()))
    expect(screen.getByTestId('info-popover')).toHaveTextContent('SELECT 1')
  })

  it('derives checkbox state from stored selected process ids after rows refresh', () => {
    act(() => {
      useProcessListStore.setState({
        selectedIdsByConnection: { c1: new Set([2]) },
      })
    })

    const { rerender } = render(<ProcessListGridView connectionId="c1" />)
    let props = lastGridProps<{ rows: Record<string, unknown>[] }>(mockCanvasBaseGridView)
    expect(props.rows.map((row) => [row.id, row.__processlistSelected])).toEqual([
      [2, true],
      [1, false],
    ])

    act(() => {
      useProcessListStore.setState({
        rowsByConnection: {
          c1: [
            { ...rows[1], time: 10 },
            { ...rows[0], time: 5 },
          ],
        },
      })
    })
    rerender(<ProcessListGridView connectionId="c1" />)

    props = lastGridProps<{ rows: Record<string, unknown>[] }>(mockCanvasBaseGridView)
    expect(props.rows.map((row) => [row.id, row.__processlistSelected])).toEqual([
      [1, false],
      [2, true],
    ])
  })
})

describe('column layout in the Playwright build', () => {
  type ProcessListTestApi = {
    openInfoPopover?: (connectionId: string, rowIndex: number) => boolean
    sentinel?: string
  }

  const mockCanvasBaseGridView = vi.fn()

  function applyCanvasBaseGridViewMock(module: typeof CanvasBaseGridViewModule) {
    replaceModuleExport(
      module,
      'CanvasBaseGridView',
      React.forwardRef<CanvasGridRef, CanvasGridProps>((props, ref) => {
        mockCanvasBaseGridView(props)

        const hostRef = React.useRef<HTMLDivElement>(null)

        React.useImperativeHandle(ref, () => ({
          element: hostRef.current,
          scrollToCell: vi.fn(),
          selectCell: vi.fn(),
        }))

        React.useLayoutEffect(() => {
          const host = hostRef.current
          if (!host) return

          host.dataset.glideColumnWidth = '[10,20,30,40,50,60,70,80]'
          host.dataset.rowMarkerWidth = '32'
          host.getBoundingClientRect = () =>
            domRect({ left: 100, top: 200, width: 800, height: 300 })

          const scroller = findGlideScroller(host)
          if (!scroller) return

          defineScrollMetric(scroller, 'scrollLeft', 15)
          defineScrollMetric(scroller, 'scrollTop', 5)
        })

        return (
          <div
            data-testid="mock-canvas-grid"
            data-row-count={props.rows?.length ?? 0}
            ref={hostRef}
          >
            <div className={GLIDE_SCROLLER_CLASS} />
          </div>
        )
      })
    )
  }

  function applyInfoCellPopoverMock(module: typeof InfoCellPopoverModule) {
    vi.spyOn(module, 'InfoCellPopover').mockImplementation(
      ({ sql, anchorRect }: { sql: string | null; anchorRect?: DOMRect | null }) =>
        sql ? (
          <div
            data-testid="info-popover"
            data-anchor-left={String(anchorRect?.x ?? '')}
            data-anchor-top={String(anchorRect?.y ?? '')}
            data-anchor-width={String(anchorRect?.width ?? '')}
            data-anchor-height={String(anchorRect?.height ?? '')}
          >
            {sql}
          </div>
        ) : null
    )
  }

  const rows: ProcessRow[] = [
    {
      id: 2,
      user: 'bob',
      host: 'h2',
      db: 'app',
      command: 'Query',
      time: 4,
      state: 'run',
      info: 'SELECT 2',
    },
    {
      id: 1,
      user: 'ada',
      host: 'h1',
      db: null,
      command: 'Sleep',
      time: 9,
      state: null,
      info: '',
    },
  ]

  async function loadPlaywrightModules() {
    vi.resetModules()
    vi.stubEnv('VITE_PLAYWRIGHT', 'true')

    const [{ ProcessListGridView }, { useProcessListStore }, canvasMod, infoMod] =
      await Promise.all([
        import('../../../components/processlist/ProcessListGridView'),
        import('../../../stores/processlist-store'),
        import('../../../components/shared/glide/CanvasBaseGridView'),
        import('../../../components/processlist/InfoCellPopover'),
      ])

    // Apply mocks to the newly-loaded module instances (vi.resetModules creates fresh instances)
    applyCanvasBaseGridViewMock(canvasMod as typeof CanvasBaseGridViewModule)
    applyInfoCellPopoverMock(infoMod as typeof InfoCellPopoverModule)

    return { ProcessListGridView, useProcessListStore }
  }

  function getProcessListTestApi(): ProcessListTestApi | undefined {
    return (window as typeof window & { __processListTestApi__?: ProcessListTestApi })
      .__processListTestApi__
  }

  describe('ProcessListGridView Playwright helpers', () => {
    beforeEach(() => {
      mockCanvasBaseGridView.mockClear()
      applyCanvasBaseGridViewMock(CanvasBaseGridViewModule)
      applyInfoCellPopoverMock(InfoCellPopoverModule)
      delete (window as typeof window & { __processListTestApi__?: ProcessListTestApi })
        .__processListTestApi__
    })

    afterEach(() => {
      vi.unstubAllEnvs()
      vi.restoreAllMocks()
      delete (window as typeof window & { __processListTestApi__?: ProcessListTestApi })
        .__processListTestApi__
    })

    it('registers a Playwright API that opens the info popover with a computed anchor rect', async () => {
      const { ProcessListGridView, useProcessListStore } = await loadPlaywrightModules()

      act(() => {
        useProcessListStore.setState({
          rowsByConnection: { c1: rows },
          selectedIdsByConnection: {},
          excludeIdleConnectionsByConnection: { c1: false },
          sortColumnByConnection: {},
        })
      })

      render(<ProcessListGridView connectionId="c1" />)

      const api = getProcessListTestApi()
      expect(api?.openInfoPopover).toBeTypeOf('function')

      let opened = false
      act(() => {
        opened = api?.openInfoPopover?.('c1', 0) ?? false
      })

      expect(opened).toBe(true)
      expect(screen.getByTestId('info-popover')).toHaveTextContent('SELECT 2')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-left', '397')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-top', '227')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-width', '80')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-height', '28')
    })

    it('returns false for mismatched targets and removes the Playwright API on unmount', async () => {
      const { ProcessListGridView, useProcessListStore } = await loadPlaywrightModules()

      act(() => {
        useProcessListStore.setState({
          rowsByConnection: { c1: rows },
          selectedIdsByConnection: {},
          excludeIdleConnectionsByConnection: { c1: false },
          sortColumnByConnection: {},
        })
      })

      const { unmount } = render(<ProcessListGridView connectionId="c1" />)

      const api = getProcessListTestApi()
      expect(api?.openInfoPopover?.('other-connection', 0)).toBe(false)
      expect(api?.openInfoPopover?.('c1', 1)).toBe(false)
      expect(screen.queryByTestId('info-popover')).toBeNull()

      unmount()

      expect(getProcessListTestApi()).toBeUndefined()
    })

    it('falls back to a default anchor rect and preserves existing Playwright API keys', async () => {
      const { ProcessListGridView, useProcessListStore } = await loadPlaywrightModules()

      ;(
        window as typeof window & { __processListTestApi__?: ProcessListTestApi }
      ).__processListTestApi__ = {
        sentinel: 'keep-me',
      }

      act(() => {
        useProcessListStore.setState({
          rowsByConnection: { c1: rows },
          selectedIdsByConnection: {},
          excludeIdleConnectionsByConnection: { c1: false },
          sortColumnByConnection: {},
        })
      })

      const { unmount } = render(<ProcessListGridView connectionId="c1" />)

      const host = screen.getByTestId('mock-canvas-grid')
      host.setAttribute('data-glide-column-width', '[]')

      let opened = false
      act(() => {
        opened = getProcessListTestApi()?.openInfoPopover?.('c1', 0) ?? false
      })

      expect(opened).toBe(true)
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-left', '320')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-top', '200')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-width', '260')
      expect(screen.getByTestId('info-popover')).toHaveAttribute('data-anchor-height', '36')

      unmount()

      expect(getProcessListTestApi()).toEqual({ sentinel: 'keep-me' })
    })
  })
})
