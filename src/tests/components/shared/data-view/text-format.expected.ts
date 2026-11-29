export const CONTROL_CHAR_ROWS: unknown[][] = [
  ['8 North Street\r\nLocated on', 1],
  ['a\nb\rc', 2],
  ['x\ty\u0007z', 3],
]

export const EXPECTED_CONTROL_CHAR_ROW_COUNT = 3

export const EXPECTED_CONTROL_CHAR_LINES = [
  'address                    id',
  '─────────────────────────  ──',
  '8 North Street¶Located on  1 ',
  'a¶b¶c                      2 ',
  'x»y z                      3 ',
]
