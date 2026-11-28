export function clearWindowBackdrop(): void {
  const root = document.documentElement
  root.classList.remove('mica')
  delete root.dataset.backdrop
}
