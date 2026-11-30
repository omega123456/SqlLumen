import type { Theme } from '@glideapps/glide-data-grid'

export const DRAWER_THEME = {
  textLight: '#999',
  textMedium: '#777',
  baseFontStyle: '13px',
  fontFamily: 'monospace',
  cellHorizontalPadding: 10,
} as Theme

export const TALL_CELL_RECT = { x: 1, y: 2, width: 30, height: 40 }
export const STANDARD_CELL_RECT = { x: 0, y: 0, width: 30, height: 20 }

export const SHORT_SKELETON_DRAW_PARAMS = {
  rect: { x: 0, y: 0, width: 50, height: 10 },
  color: 'red',
  horizontalPadding: 4,
  lineHeight: 20,
}

export const COLLAPSED_SKELETON_DRAW_PARAMS = {
  rect: { x: 0, y: 0, width: 8, height: 28 },
  color: 'red',
  horizontalPadding: 4,
  lineHeight: 13,
}
