export const DEFAULT_PANE_WIDTH_PX = 420

export interface PaneLayout {
  openConnections: Record<string, boolean>
  activityOpen: boolean
  widthPx: number
  composerFocusConnection: string | null
}

export const INITIAL_PANE_LAYOUT: PaneLayout = {
  openConnections: {},
  activityOpen: false,
  widthPx: DEFAULT_PANE_WIDTH_PX,
  composerFocusConnection: null,
}
