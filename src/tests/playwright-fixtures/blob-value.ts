import type { BlobValueResponse } from '../../types/schema'
import { SAMPLE_PNG_1X1_BASE64 } from '../helpers/shared-ipc-fixtures'

export const DEFAULT_BLOB_VALUE: BlobValueResponse = {
  base64: SAMPLE_PNG_1X1_BASE64,
  byteLength: 70,
  tooLarge: false,
}

export const NULL_BLOB_VALUE: BlobValueResponse = {
  base64: null,
  byteLength: 0,
  tooLarge: false,
}

export const EMPTY_BLOB_VALUE: BlobValueResponse = {
  base64: '',
  byteLength: 0,
  tooLarge: false,
}

export const TOO_LARGE_BLOB_VALUE: BlobValueResponse = {
  base64: null,
  byteLength: 12 * 1024 * 1024,
  tooLarge: true,
}

export const BLOB_VIEWER_SCREENSHOT_STATES = {
  null: NULL_BLOB_VALUE,
  empty: EMPTY_BLOB_VALUE,
  tooLarge: TOO_LARGE_BLOB_VALUE,
} satisfies Record<'null' | 'empty' | 'tooLarge', BlobValueResponse>

export const DEFAULT_BLOB_VALUE_BY_KEY: Record<string, BlobValueResponse> = {
  default: DEFAULT_BLOB_VALUE,
  photo: DEFAULT_BLOB_VALUE,
  photo_large: TOO_LARGE_BLOB_VALUE,
  photo_null: NULL_BLOB_VALUE,
  photo_empty: EMPTY_BLOB_VALUE,
}
