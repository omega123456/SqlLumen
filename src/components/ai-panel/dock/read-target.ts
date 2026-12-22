import type { ReviewSource } from '../query-review-support'
import { targetOf } from '../query-review-support'
import { plainTarget } from '../query-status'

export function readTarget(source: ReviewSource): string {
  return plainTarget(targetOf(source))
}
