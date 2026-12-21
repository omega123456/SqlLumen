export function hasVisibleThinking(thinking: string | undefined): boolean {
  return (thinking ?? '').trim() !== ''
}
