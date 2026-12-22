import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import { Group, Panel, Separator, type PanelSize } from 'react-resizable-panels'
import { joinClassNames } from '../../lib/class-names'
import { FOCUS_RING } from '../../lib/focus-ring'
import { dispatchWorkspaceLayoutResize } from '../../lib/workspace-layout-events'
import { useElementSize } from '../../hooks/use-element-size'
import { useSettingsStore } from '../../stores/settings-store'
import {
  isPaneOpen,
  rememberPaneWidth,
  requestComposerFocus,
  setPaneOpen,
} from '../../stores/ai-store/activity'
import { useAssistantStore } from '../../stores/ai-store/sessions'
import type { WorkspaceTab } from '../../types/schema'
import AiPanelSkeleton from '../skeletons/AiPanelSkeleton'
import { QueryWorkspaceAiRail } from '../ai-panel/QueryWorkspaceAiRail'

const LazyAiPanel = lazy(() => import('../ai-panel/AiPanel'))

const EDITOR_MIN_WIDTH_PX = 480
const PANE_MIN_WIDTH_PX = 300
const PANE_MAX_SIZE = '60%'
const MAIN_PANEL_ID = 'workspace-main'
const ASSISTANT_PANEL_ID = 'workspace-assistant'

export interface WorkspaceBodyProps {
  tabs: WorkspaceTab[]
  activeTabId: string | null
  connectionId: string
  sessionId?: string
  renderTabStack: (props: {
    tabs: WorkspaceTab[]
    activeTabId: string | null
    connectionId: string
    sessionId?: string
  }) => ReactNode
}

function useAiEnabledSetting(): boolean {
  return useSettingsStore((state) => (state.settings['ai.enabled'] ?? 'false') === 'true')
}

interface PaneMode {
  isOpen: boolean
  isDrawer: boolean
  widthPx: number
}

function usePaneMode(connectionId: string, containerWidth: number): PaneMode {
  const isOpen = useAssistantStore((state) => isPaneOpen(state, connectionId))
  const widthPx = useAssistantStore((state) => state.pane.widthPx)
  const isMeasured = containerWidth > 0
  const leavesEditorTooNarrow = containerWidth - widthPx < EDITOR_MIN_WIDTH_PX
  return { isOpen: isOpen, isDrawer: isMeasured && leavesEditorTooNarrow, widthPx: widthPx }
}

interface AssistantPaneProps {
  connectionId: string
  onClose: () => void
}

const AssistantPaneContent = memo(function AssistantPaneContent({
  connectionId,
  onClose,
}: AssistantPaneProps) {
  return (
    <Suspense fallback={<AiPanelSkeleton />}>
      <LazyAiPanel connectionId={connectionId} onClose={onClose} />
    </Suspense>
  )
})

function AssistantDrawer({ connectionId, onClose }: AssistantPaneProps) {
  return (
    <div
      className="absolute inset-y-0 right-11 z-20 flex w-assistant-pane max-w-viewport-cap border-l border-light-stroke-divider shadow-light-flyout dark:border-dark-stroke-divider dark:shadow-dark-flyout"
      role="dialog"
      aria-label="AI assistant"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        if (event.defaultPrevented) return
        event.stopPropagation()
        onClose()
      }}
      data-testid="ai-assistant-drawer"
    >
      <div className="min-w-0 flex-1">
        <AssistantPaneContent connectionId={connectionId} onClose={onClose} />
      </div>
    </div>
  )
}

function useRailToggle(connectionId: string, isOpen: boolean) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const returnsFocusToRail = useRef(false)
  const close = useCallback(() => {
    returnsFocusToRail.current = true
    setPaneOpen(connectionId, false)
  }, [connectionId])
  const toggle = useCallback(() => {
    if (isPaneOpen(useAssistantStore.getState(), connectionId)) {
      close()
      return
    }
    setPaneOpen(connectionId, true)
    requestComposerFocus(connectionId)
  }, [connectionId, close])
  useLayoutEffect(() => {
    if (isOpen) return
    if (!returnsFocusToRail.current) return
    returnsFocusToRail.current = false
    triggerRef.current?.focus()
  }, [isOpen])
  return { triggerRef, close, toggle }
}

interface AssistantSplitPaneProps extends AssistantPaneProps {
  widthPx: number
}

function AssistantSplitPane({ connectionId, widthPx, onClose }: AssistantSplitPaneProps) {
  return (
    <>
      <Separator
        className={joinClassNames([
          'shrink-0 grow-0 basis-resize-handle cursor-col-resize',
          FOCUS_RING,
        ])}
      />
      <Panel
        id={ASSISTANT_PANEL_ID}
        defaultSize={`${widthPx}px`}
        minSize={`${PANE_MIN_WIDTH_PX}px`}
        maxSize={PANE_MAX_SIZE}
        groupResizeBehavior="preserve-pixel-size"
        className="relative min-w-0 overflow-hidden border-l border-light-stroke-divider dark:border-dark-stroke-divider"
        onResize={(size: PanelSize) => rememberPaneWidth(size.inPixels)}
      >
        <AssistantPaneContent connectionId={connectionId} onClose={onClose} />
      </Panel>
    </>
  )
}

export function WorkspaceBody({
  tabs,
  activeTabId,
  connectionId,
  sessionId,
  renderTabStack,
}: WorkspaceBodyProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(containerRef)
  const aiEnabled = useAiEnabledSetting()
  const pane = usePaneMode(connectionId, width)
  const { triggerRef, close, toggle } = useRailToggle(connectionId, pane.isOpen)
  const showsSplitPane = aiEnabled && pane.isOpen && !pane.isDrawer
  const showsDrawer = aiEnabled && pane.isOpen && pane.isDrawer
  const showsRail = aiEnabled && !showsSplitPane

  useEffect(() => {
    dispatchWorkspaceLayoutResize()
  }, [showsSplitPane])

  return (
    <div
      ref={containerRef}
      className="relative flex h-full min-h-0 min-w-0 flex-row"
      data-testid="workspace-body"
      data-assistant-mode={pane.isDrawer ? 'drawer' : 'split'}
    >
      <Group orientation="horizontal" className="flex h-full min-h-0 min-w-0 flex-row">
        <Panel
          id={MAIN_PANEL_ID}
          minSize={`${EDITOR_MIN_WIDTH_PX}px`}
          className="relative min-w-0 flex-1"
          onResize={() => dispatchWorkspaceLayoutResize()}
        >
          {renderTabStack({ tabs, activeTabId, connectionId, sessionId })}
        </Panel>
        {showsRail && (
          <QueryWorkspaceAiRail
            connectionId={connectionId}
            isOpen={pane.isOpen}
            onToggle={toggle}
            triggerRef={triggerRef}
          />
        )}
        {showsSplitPane && (
          <AssistantSplitPane connectionId={connectionId} widthPx={pane.widthPx} onClose={close} />
        )}
      </Group>
      {showsDrawer && <AssistantDrawer connectionId={connectionId} onClose={close} />}
    </div>
  )
}
