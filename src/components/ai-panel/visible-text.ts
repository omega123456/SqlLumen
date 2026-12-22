export function hasVisibleText(text: string | undefined): boolean {
  return (text ?? '').trim() !== ''
}
