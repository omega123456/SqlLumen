export const MOCK_UPDATE_RID = 101
export const COMPLETE_DOWNLOAD_PERCENT = 100
export const PARTIAL_DOWNLOAD_PERCENT = 40
export const MACOS_PROGRESS_CHUNKS = [25, 25, 50]
export const PARTIAL_PROGRESS_CHUNKS = [40]
export const FULL_PROGRESS_CHUNKS = [100]

export function makeAvailableUpdateMetadata(version = '2.0.0') {
  return {
    rid: MOCK_UPDATE_RID,
    version: version,
    currentVersion: '1.0.0',
    date: '2026-05-17T12:00:00.000Z',
    body: `Release ${version}`,
    rawJson: null,
  }
}
