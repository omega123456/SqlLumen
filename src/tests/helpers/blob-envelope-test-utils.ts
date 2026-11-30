import { base64ToBytes, isBlobEnvelope } from '../../lib/blob-utils'
import type { BlobEnvelope } from '../../types/schema'

interface BytesBlobEnvelope extends BlobEnvelope {
  kind: 'bytes'
  base64: string
}

function isBytesBlobEnvelope(value: unknown): value is BytesBlobEnvelope {
  return isBlobEnvelope(value) && value.kind === 'bytes'
}

export function bytesOfBlobEnvelope(value: unknown): number[] {
  if (!isBytesBlobEnvelope(value)) {
    throw new Error(`Expected a bytes blob envelope, received ${JSON.stringify(value)}`)
  }
  return Array.from(base64ToBytes(value.base64))
}
