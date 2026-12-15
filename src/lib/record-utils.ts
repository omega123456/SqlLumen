export function withoutKey<TValue>(
  record: Record<string, TValue>,
  key: string
): Record<string, TValue> {
  const remaining = { ...record }
  delete remaining[key]
  return remaining
}

export function filterRecord<TValue>(
  items: Record<string, TValue>,
  keep: (key: string, value: TValue) => boolean
): Record<string, TValue> {
  const kept: Record<string, TValue> = {}
  for (const [key, value] of Object.entries(items)) {
    if (keep(key, value)) kept[key] = value
  }
  return kept
}
