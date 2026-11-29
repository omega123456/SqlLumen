export function lastScrollTarget(scrollSpy: { mock: { contexts: unknown[] } }): unknown {
  return scrollSpy.mock.contexts[scrollSpy.mock.contexts.length - 1]
}
