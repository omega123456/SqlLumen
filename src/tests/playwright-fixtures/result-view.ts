import {
  DEFAULT_ROW_CEILING,
  FIRST_WINDOW_ROWS,
  MAX_WINDOW_ROWS,
} from '../helpers/shared-ipc-fixtures'
import type {
  PlaywrightQueryResult,
  PlaywrightQueryResultFixture,
  PlaywrightResultWindow,
  PlaywrightViewSpec,
} from './types'

// ---------------------------------------------------------------------------
// View model (mirrors src-tauri/src/mysql/result_view.rs closely enough for E2E)
// ---------------------------------------------------------------------------

/** `compare_json_values`: NULLs last (ascending), numbers numeric, strings by code unit. */
export function compareResultValues(left: unknown, right: unknown): number {
  if (left === null || left === undefined) return right === null || right === undefined ? 0 : 1
  if (right === null || right === undefined) return -1
  if (typeof left === 'number' && typeof right === 'number') return left - right
  const leftAsText = typeof left === 'string' ? left : JSON.stringify(left)
  const rightAsText = typeof right === 'string' ? right : JSON.stringify(right)
  if (leftAsText < rightAsText) return -1
  if (leftAsText > rightAsText) return 1
  return 0
}

const LIKE_WILDCARD_PATTERN: Record<string, string> = {
  '%': '[\\s\\S]*',
  _: '[\\s\\S]',
}

function escapeLikeChar(char: string): string {
  return LIKE_WILDCARD_PATTERN[char] ?? char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function likeToRegExp(pattern: string): RegExp {
  const source = Array.from(pattern, escapeLikeChar).join('')
  return new RegExp(`^${source}$`, 'i')
}

interface ConditionOperands {
  text: string
  conditionValue: string
  numeric: number
  target: number
  bothNumeric: boolean
}

type ConditionComparator = (operands: ConditionOperands) => boolean

const CONDITION_COMPARATORS: Record<string, ConditionComparator> = {
  '==': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric === target : text === conditionValue,
  '!=': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric !== target : text !== conditionValue,
  '>': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric > target : text > conditionValue,
  '>=': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric >= target : text >= conditionValue,
  '<': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric < target : text < conditionValue,
  '<=': ({ bothNumeric, numeric, target, text, conditionValue }) =>
    bothNumeric ? numeric <= target : text <= conditionValue,
  LIKE: ({ text, conditionValue }) => likeToRegExp(conditionValue).test(text),
  'NOT LIKE': ({ text, conditionValue }) => !likeToRegExp(conditionValue).test(text),
}

function matchesCondition(value: unknown, operator: string, conditionValue: string): boolean {
  if (operator === 'IS NULL') return value === null || value === undefined
  if (operator === 'IS NOT NULL') return value !== null && value !== undefined
  if (value === null || value === undefined) return false
  const text = String(value)
  const numeric = Number(text)
  const target = Number(conditionValue)
  const bothNumeric =
    text.trim() !== '' &&
    conditionValue.trim() !== '' &&
    Number.isFinite(numeric) &&
    Number.isFinite(target)
  const comparator = CONDITION_COMPARATORS[operator]
  if (!comparator) return true
  return comparator({ text, conditionValue, numeric, target, bothNumeric })
}

/**
 * The view of a result: base indices in view order. Tombstoned rows are
 * excluded, conditions on unknown columns are dropped, and the sort is stable
 * over base order (each sort starts from base order).
 */
export function buildResultView(
  fixture: Pick<PlaywrightQueryResultFixture, 'rows' | 'columns'>,
  spec: PlaywrightViewSpec | null,
  tombstones: ReadonlySet<number> = new Set()
): number[] {
  const columnIndex = (name: string) => fixture.columns.findIndex((column) => column.name === name)
  const filters = (spec?.filters ?? [])
    .map((condition) => ({ ...condition, index: columnIndex(condition.column) }))
    .filter((condition) => condition.index >= 0)
  const indices: number[] = []
  fixture.rows.forEach((row, base) => {
    if (tombstones.has(base)) return
    if (
      filters.every((filter) => matchesCondition(row[filter.index], filter.operator, filter.value))
    ) {
      indices.push(base)
    }
  })
  const sortIndex = spec?.sort ? columnIndex(spec.sort.column) : -1
  if (spec?.sort && sortIndex >= 0) {
    const direction = spec.sort.direction === 'desc' ? -1 : 1
    indices.sort(
      (leftIndex, rightIndex) =>
        direction *
          compareResultValues(
            fixture.rows[leftIndex][sortIndex],
            fixture.rows[rightIndex][sortIndex]
          ) || leftIndex - rightIndex
    )
  }
  return indices
}

export interface SliceResultWindowParams {
  fixture: Pick<PlaywrightQueryResultFixture, 'rows'>
  view: readonly number[]
  offset: number
  limit: number
}

export function sliceResultWindow(params: SliceResultWindowParams): PlaywrightResultWindow {
  const { fixture, view, offset, limit } = params
  const start = Math.max(0, Math.min(offset, view.length))
  const end = Math.min(view.length, start + Math.max(0, Math.min(limit, MAX_WINDOW_ROWS)))
  const baseIndices = view.slice(start, end)
  return {
    offset: start,
    rows: baseIndices.map((base) => fixture.rows[base]),
    baseIndices: baseIndices,
  }
}

export interface WindowedQueryResultParams {
  fixture: PlaywrightQueryResultFixture
  view: readonly number[]
  viewVersion: number
  liveRows: number
}

export function toWindowedQueryResult(params: WindowedQueryResultParams): PlaywrightQueryResult {
  const { fixture, view, viewVersion, liveRows } = params
  const firstWindow = sliceResultWindow({
    fixture: fixture,
    view: view,
    offset: 0,
    limit: FIRST_WINDOW_ROWS,
  })
  return {
    queryId: fixture.queryId,
    columns: fixture.columns,
    totalRows: liveRows,
    executionTimeMs: fixture.executionTimeMs,
    totalTimeMs: fixture.totalTimeMs,
    affectedRows: fixture.affectedRows,
    autoLimitApplied: fixture.autoLimitApplied,
    viewRowCount: view.length,
    viewVersion: viewVersion,
    truncated: fixture.truncated ?? false,
    rowCeiling: fixture.rowCeiling ?? DEFAULT_ROW_CEILING,
    appliedRowLimit: fixture.appliedRowLimit ?? null,
    fullExportBlockedReason: fixture.fullExportBlockedReason ?? null,
    firstWindow: firstWindow,
    ...(fixture.sourceSql !== undefined
      ? {
          sourceSql: fixture.sourceSql,
          reExecutable: fixture.reExecutable ?? true,
          error: fixture.error ?? null,
        }
      : {}),
  }
}
