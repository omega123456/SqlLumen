function isMissing(value: unknown): value is null | undefined {
  return value === null || value === undefined
}

export function requireDefined<TValue>(value: TValue | null | undefined, label = 'value'): TValue {
  if (isMissing(value)) {
    throw new Error(`Expected ${label} to be defined`)
  }
  return value
}

export interface Deferred<TValue> {
  promise: Promise<TValue>
  resolve: (value: TValue | PromiseLike<TValue>) => void
  reject: (reason?: unknown) => void
}

export function createDeferred<TValue = unknown>(): Deferred<TValue> {
  let resolvePromise: ((value: TValue | PromiseLike<TValue>) => void) | undefined
  let rejectPromise: ((reason?: unknown) => void) | undefined
  const promise = new Promise<TValue>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return {
    promise: promise,
    resolve: requireDefined(resolvePromise, 'deferred resolve'),
    reject: requireDefined(rejectPromise, 'deferred reject'),
  }
}
