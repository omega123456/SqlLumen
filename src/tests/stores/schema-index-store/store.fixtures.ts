export const PROFILE_ONE = 'profile-1'
export const PROFILE_TWO = 'profile-2'

export const EMBEDDING_PROGRESS = {
  profileId: PROFILE_ONE,
  phase: 'embedding' as const,
  tablesDone: 5,
  tablesTotal: 10,
}

export const LOADING_SCHEMA_PROGRESS = {
  profileId: PROFILE_ONE,
  phase: 'loading_schema' as const,
  tablesDone: 7,
  tablesTotal: 0,
}

export const FINALIZING_PROGRESS = {
  profileId: PROFILE_ONE,
  phase: 'finalizing' as const,
  tablesDone: 10,
  tablesTotal: 10,
}

export const MULTI_SESSION_PROGRESS = {
  profileId: PROFILE_ONE,
  phase: 'embedding' as const,
  tablesDone: 3,
  tablesTotal: 8,
}

export const EMPTY_LOADING_PROGRESS = {
  profileId: PROFILE_ONE,
  phase: 'loading_schema' as const,
  tablesDone: 0,
  tablesTotal: 0,
}

export const UNKNOWN_PROFILE_PROGRESS = {
  profileId: 'unknown-profile',
  phase: 'embedding' as const,
  tablesDone: 1,
  tablesTotal: 10,
}
