import { test } from '@playwright/test'
import {
  assertAliasAfterWhereCondition,
  assertCteAliasColumns,
  assertDerivedTableAliasColumns,
  assertQualifiedEventsAliasColumns,
  assertSuggestionRowBoxDisplay,
  assertUpdateAliasColumns,
  assertUsersAliasColumns,
  assertWhereAfterConditionColumns,
  assertWhereColumnsRankedAboveKeywords,
  runWarmUpFlow,
} from './query-autocomplete/aliases-and-ranking'
import {
  assertBuiltInSqlFunctions,
  assertCallSuggestsDatabasesAndProcedures,
  assertInvalidTableDotDoesNotSuggestColumns,
  assertMalformedSchemaMetadataIgnored,
  assertNoLowercaseSqlSnippets,
  assertSelectStarSuggestsClauseKeywords,
  assertStatementAfterUnfinishedSuggestsKeywords,
} from './query-autocomplete/clauses-and-resilience'
import {
  assertFromIgnoresConnectionDefaultDatabase,
  assertFromRanksDatabasesAboveKeywords,
  assertFromWithoutSelectedDatabase,
  assertFromWithSelectedDatabaseRanksSchemaBeforeKeywords,
  assertFromWithSelectedDatabaseScopesTables,
  assertObjectBrowserDatabaseChangesSessionDatabase,
} from './query-autocomplete/database-scoping'

test.describe('Monaco SQL autocomplete', () => {
  test('warm-up: full autocomplete flow to prime all browser caches', async ({ page }) => {
    await runWarmUpFlow(page)
  })

  test('suggestion row contents render as a box so their padding applies', async ({ page }) => {
    await assertSuggestionRowBoxDisplay(page)
  })

  test('alias completion: FROM users t → t. suggests users columns', async ({ page }) => {
    await assertUsersAliasColumns(page)
  })

  test('alias completion: FROM analytics_db.events e → e. suggests events columns', async ({
    page,
  }) => {
    await assertQualifiedEventsAliasColumns(page)
  })

  test('context-aware ranking: WHERE clause → columns ranked above keywords', async ({ page }) => {
    await assertWhereColumnsRankedAboveKeywords(page)
  })

  test('FROM without a selected database suggests databases but not random tables', async ({
    page,
  }) => {
    await assertFromWithoutSelectedDatabase(page)
  })

  test('FROM ranks databases above keywords when no database is selected', async ({ page }) => {
    await assertFromRanksDatabasesAboveKeywords(page)
  })

  test('FROM with a database selected scopes table suggestions to that database', async ({
    page,
  }) => {
    await assertFromWithSelectedDatabaseScopesTables(page)
  })

  test('selecting a database in object browser changes the session database used for queries', async ({
    page,
  }) => {
    await assertObjectBrowserDatabaseChangesSessionDatabase(page)
  })

  test('FROM with a selected database suggests databases and scoped tables before keywords', async ({
    page,
  }) => {
    await assertFromWithSelectedDatabaseRanksSchemaBeforeKeywords(page)
  })

  test('FROM ignores connection default database when no object-browser database is selected', async ({
    page,
  }) => {
    await assertFromIgnoresConnectionDefaultDatabase(page)
  })

  test('invalid FROM table-dot syntax does not suggest columns', async ({ page }) => {
    await assertInvalidTableDotDoesNotSuggestColumns(page)
  })

  test('autocomplete does not show lowercase SQL snippets', async ({ page }) => {
    await assertNoLowercaseSqlSnippets(page)
  })

  test('a statement after an unfinished one still suggests statement keywords', async ({
    page,
  }) => {
    await assertStatementAfterUnfinishedSuggestsKeywords(page)
  })

  test('autocomplete suggests built-in SQL functions in expression context', async ({ page }) => {
    await assertBuiltInSqlFunctions(page)
  })

  test('CALL suggests database names and scoped procedures', async ({ page }) => {
    await assertCallSuggestsDatabasesAndProcedures(page)
  })

  test('CTE alias: r. suggests the CTE select-list columns', async ({ page }) => {
    await assertCteAliasColumns(page)
  })

  test('derived-table alias: d. suggests the subquery columns', async ({ page }) => {
    await assertDerivedTableAliasColumns(page)
  })

  test('alias completion after an earlier WHERE condition suggests the aliased table columns', async ({
    page,
  }) => {
    await assertAliasAfterWhereCondition(page)
  })

  test('UPDATE alias completion suggests the aliased table columns', async ({ page }) => {
    await assertUpdateAliasColumns(page)
  })

  test('WHERE after a complete condition still suggests the FROM table columns', async ({
    page,
  }) => {
    await assertWhereAfterConditionColumns(page)
  })

  test('SELECT * suggests clause keywords instead of columns', async ({ page }) => {
    await assertSelectStarSuggestsClauseKeywords(page)
  })

  test('autocomplete ignores malformed schema metadata instead of emitting invalid Monaco items', async ({
    page,
  }) => {
    await assertMalformedSchemaMetadataIgnored(page)
  })
})
