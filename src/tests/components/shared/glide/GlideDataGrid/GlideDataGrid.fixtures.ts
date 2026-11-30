import type { ElementSize } from '../../../../../hooks/use-element-size'

export const DEFAULT_HOST_SIZE: ElementSize = { width: 400, height: 300 }
export const WIDER_HOST_SIZE: ElementSize = { width: 500, height: 300 }
export const ZERO_HOST_SIZE: ElementSize = { width: 0, height: 0 }

export const ID_COLUMNS = [{ title: 'Id', width: 80 }]

export const ID_NAME_ACTIVE_COLUMNS = [
  { title: 'Id', width: 80 },
  { title: 'Name', width: 160 },
  { title: 'Active', width: 96 },
]

export const SINGLE_ROW = [{ id: 1 }]
export const TWO_ROWS = [{ id: 1 }, { id: 2 }]
