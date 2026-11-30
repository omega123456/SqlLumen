import type { CustomHeaderDrawing } from '../../../../components/shared/glide/glide-header-rendering'

export const DECORATED_HEADER_ARGS = {
  column: { title: 'Age' },
  rect: { x: 1, y: 2, width: 100, height: 30 },
} as CustomHeaderDrawing['args']

export const DECORATED_HEADER_THEME = {
  bgSearchResult: '#eee',
  textHeaderSelected: '#111',
  textHeader: '#222',
  headerFontStyle: 'bold 12px',
  fontFamily: 'sans-serif',
  cellHorizontalPadding: 8,
} as CustomHeaderDrawing['theme']

export const GENERATED_HEADER_ARGS = {
  column: { title: 'total' },
  rect: { x: 0, y: 0, width: 120, height: 28 },
} as CustomHeaderDrawing['args']

export const GENERATED_HEADER_THEME = {
  textHeader: '#222',
  headerFontStyle: '12px',
  fontFamily: 'sans-serif',
  cellHorizontalPadding: 8,
} as CustomHeaderDrawing['theme']

export const PLAIN_HEADER_ARGS = {
  column: { title: 'Name' },
  rect: { x: 4, y: 6, width: 120, height: 28 },
} as CustomHeaderDrawing['args']

export const PLAIN_HEADER_THEME = {
  bgSearchResult: '#eee',
  textHeaderSelected: '#111',
  textHeader: '#222',
  headerFontStyle: '12px',
  fontFamily: 'sans-serif',
  cellHorizontalPadding: 10,
} as CustomHeaderDrawing['theme']
