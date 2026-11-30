export const MONACO_KEY_CODES = {
  F1: 59,
  F9: 78,
  F12: 81,
  KeyH: 38,
  KeyN: 49,
  KeyR: 48,
  KeyT: 52,
  Enter: 3,
  Tab: 2,
  Comma: 6,
} as const

export const MONACO_F5_KEY_CODE = 63

export const MONACO_KEY_MODS = {
  CtrlCmd: 2048,
  Shift: 1024,
  Alt: 512,
  WinCtrl: 256,
} as const

export const MONACO_MARKER_SEVERITY = { Warning: 4 } as const

export const MONACO_COMPLETION_ITEM_KIND = {
  Keyword: 14,
  Class: 5,
  Field: 4,
  Module: 8,
  Function: 2,
  Text: 1,
  Snippet: 27,
} as const

export const MONACO_COMPLETION_ITEM_INSERT_TEXT_RULE = { InsertAsSnippet: 4 } as const
