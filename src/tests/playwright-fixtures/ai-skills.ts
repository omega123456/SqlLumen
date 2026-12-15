import type { AiSkill, StoredInstructions } from '../../lib/ai-instructions-commands'
import { PLAYWRIGHT_MOCK_CONNECTION_ID } from './connections'

const FIXTURE_TIMESTAMP = '2026-12-14T09:00:00.000000+00:00'

export const AI_INSTRUCTIONS: StoredInstructions[] = [
  {
    id: 1,
    scope: 'global',
    groupId: null,
    connectionId: null,
    content:
      'Answer in British English.\nPrefer CTEs to nested subqueries.\nAlways show the SQL you ran.',
    updatedAt: FIXTURE_TIMESTAMP,
  },
  {
    id: 2,
    scope: 'connection',
    groupId: null,
    connectionId: PLAYWRIGHT_MOCK_CONNECTION_ID,
    content:
      'Money columns are integers in pence; divide by 100 for pounds.\norders.status uses the codes in order_status.',
    updatedAt: FIXTURE_TIMESTAMP,
  },
]

function skill(fields: Omit<AiSkill, 'createdAt' | 'updatedAt'>): AiSkill {
  return { ...fields, createdAt: FIXTURE_TIMESTAMP, updatedAt: FIXTURE_TIMESTAMP }
}

export const AI_SKILLS: AiSkill[] = [
  skill({
    id: 1,
    scope: 'connection',
    groupId: null,
    connectionId: PLAYWRIGHT_MOCK_CONNECTION_ID,
    name: 'check-naming',
    description:
      'Check tables against our naming rules: snake_case, singular table names, <table>_id foreign keys.',
    argumentHint: 'table or schema',
    invocation: 'both',
    body: '1. Read the columns of each table named.\n2. Flag table names that are plural or not snake_case.\n3. Flag foreign keys not named <table>_id.\n4. Reply with a table: object, problem, suggested name.',
  }),
  skill({
    id: 2,
    scope: 'connection',
    groupId: null,
    connectionId: PLAYWRIGHT_MOCK_CONNECTION_ID,
    name: 'explain-slow-query',
    description:
      'Explain why a query is slow with EXPLAIN ANALYZE and suggest one index. Use when the user mentions a slow or timing-out query.',
    argumentHint: 'query or tab name',
    invocation: 'both',
    body: '1. Get the plan with EXPLAIN ANALYZE.\n2. Name the step that reads the most rows.\n3. Suggest at most one index.',
  }),
  skill({
    id: 3,
    scope: 'global',
    groupId: null,
    connectionId: null,
    name: 'explain-slow-query',
    description: 'Explain a slow query.',
    argumentHint: 'query',
    invocation: 'both',
    body: 'Explain the plan.',
  }),
  skill({
    id: 4,
    scope: 'global',
    groupId: null,
    connectionId: null,
    name: 'migration-review',
    description: 'Review a migration for table locks, long copies and a missing rollback.',
    argumentHint: 'migration SQL',
    invocation: 'both',
    body: 'Check every ALTER for locking and every migration for a rollback.',
  }),
  skill({
    id: 5,
    scope: 'global',
    groupId: null,
    connectionId: null,
    name: 'pii-scan',
    description: 'Find columns that may hold personal data and suggest how to mask them.',
    argumentHint: 'schema',
    invocation: 'model',
    body: 'List columns whose names suggest personal data.',
  }),
]
