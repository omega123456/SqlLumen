import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { noCountOnlyAssertionsRulesPlugin } from './scripts/eslint-no-count-only-assertions.mjs'
import { localRulesPlugin as namedConditionsPlugin } from './scripts/eslint-named-conditions.mjs'
import { tailwindRulesPlugin } from './scripts/eslint-tailwind-classes.mjs'
import { testFunctionLengthRulesPlugin } from './scripts/eslint-test-function-length.mjs'

const PRODUCTION_SOURCE_FILES = ['src/**/*.{ts,tsx}']
const TEST_SOURCE_FILES = ['src/tests/**']
export const TEST_CODE_FILES = ['src/tests/**/*.{ts,tsx}', 'e2e/**/*.ts']
const EXPECTED_DATA_FILES = [
  'src/tests/**/*.expected.ts',
  'src/tests/**/*.fixtures.ts',
  'src/tests/helpers/*-fixtures.ts',
  'src/tests/playwright-fixtures/**',
  'e2e/**/*.expected.ts',
  'e2e/**/*.fixtures.ts',
]
const CONSOLE_SINK_FILES = ['src/lib/app-log-commands.ts']
const TEST_CONSOLE_SINK_FILES = ['src/tests/setup.ts']
const MODULE_CSS_IMPORT_PATTERN = '**/*.module.css'
const MODULE_CSS_MESSAGE =
  'CSS Modules are not allowed; style with Tailwind utilities (see the Styling constraint in CLAUDE.md)'
const MONACO_SQL_LANGUAGES_ROOT_MESSAGE =
  'The package root re-exports every dt-sql-parser dialect onto the main thread (+7 MB); import values from monaco-sql-languages/esm/<module>.js, or EntityContextType from dt-sql-parser'
const localRulesPlugin = {
  rules: {
    ...namedConditionsPlugin.rules,
    ...tailwindRulesPlugin.rules,
    ...noCountOnlyAssertionsRulesPlugin.rules,
    ...testFunctionLengthRulesPlugin.rules,
  },
}

const MINIMUM_IDENTIFIER_LENGTH = 2
const NUMBERS_ALLOWED_INLINE = [0, 1, -1]
const NUMBERS_ALLOWED_INLINE_IN_TESTS = [0, 1]
const MAXIMUM_COMPLEXITY = 10
const MAXIMUM_PARAMETERS = 3
const MAXIMUM_BLOCK_DEPTH = 2
const MAXIMUM_FUNCTION_LINES = 60
const MAXIMUM_FILE_LINES = 400
const ELSE_MESSAGE = 'Use guard clauses, a lookup table, or a named function instead of else'

const ID_LENGTH_SETTING = [
  'error',
  { min: MINIMUM_IDENTIFIER_LENGTH, properties: 'never', exceptions: ['_'] },
]
const ELSE_SETTING = ['error', { selector: 'IfStatement[alternate]', message: ELSE_MESSAGE }]
const FUNCTION_LENGTH_SETTING = [
  'error',
  { max: MAXIMUM_FUNCTION_LINES, skipBlankLines: true, skipComments: true },
]
const FILE_LENGTH_SETTING = [
  'error',
  { max: MAXIMUM_FILE_LINES, skipBlankLines: true, skipComments: true },
]

function magicNumbersSetting({ allowedNumbers, detectObjectProperties }) {
  return [
    'error',
    {
      ignore: allowedNumbers,
      detectObjects: detectObjectProperties,
      ignoreArrayIndexes: true,
      ignoreDefaultValues: true,
      ignoreClassFieldInitialValues: true,
      ignoreEnums: true,
      ignoreNumericLiteralTypes: true,
      ignoreReadonlyClassProperties: true,
      ignoreTypeIndexes: true,
    },
  ]
}

const CONFORMANCE_RULE_SCOPES = [
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'no-console': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'id-length': ID_LENGTH_SETTING },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: {
      'no-magic-numbers': 'off',
      '@typescript-eslint/no-magic-numbers': magicNumbersSetting({
        allowedNumbers: NUMBERS_ALLOWED_INLINE,
        detectObjectProperties: false,
      }),
    },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'object-shorthand': ['error', 'consistent'] },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'no-restricted-syntax': ELSE_SETTING },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'no-nested-ternary': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { complexity: ['error', MAXIMUM_COMPLEXITY] },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'local/named-conditions': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'local/tailwind-classes': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'max-params': ['error', MAXIMUM_PARAMETERS] },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { '@typescript-eslint/no-unnecessary-type-assertion': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { '@typescript-eslint/no-non-null-assertion': 'error' },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'max-depth': ['error', MAXIMUM_BLOCK_DEPTH] },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'max-lines-per-function': FUNCTION_LENGTH_SETTING },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    rules: { 'max-lines': FILE_LENGTH_SETTING },
  },
]

export const TEST_CONFORMANCE_RULE_SCOPES = [
  {
    files: TEST_CODE_FILES,
    ignores: TEST_CONSOLE_SINK_FILES,
    rules: { 'no-console': 'error' },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'id-length': ID_LENGTH_SETTING },
  },
  {
    files: TEST_CODE_FILES,
    ignores: EXPECTED_DATA_FILES,
    rules: {
      'no-magic-numbers': 'off',
      '@typescript-eslint/no-magic-numbers': magicNumbersSetting({
        allowedNumbers: NUMBERS_ALLOWED_INLINE_IN_TESTS,
        detectObjectProperties: true,
      }),
    },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'object-shorthand': ['error', 'consistent'] },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'no-restricted-syntax': ELSE_SETTING },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'no-nested-ternary': 'error' },
  },
  {
    files: TEST_CODE_FILES,
    rules: { complexity: ['error', MAXIMUM_COMPLEXITY] },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'local/named-conditions': 'error' },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'max-params': ['error', MAXIMUM_PARAMETERS] },
  },
  {
    files: TEST_CODE_FILES,
    rules: { '@typescript-eslint/no-unnecessary-type-assertion': 'error' },
  },
  {
    files: TEST_CODE_FILES,
    rules: { '@typescript-eslint/no-non-null-assertion': 'error' },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'max-depth': ['error', MAXIMUM_BLOCK_DEPTH] },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'local/test-function-length': FUNCTION_LENGTH_SETTING },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'max-lines': FILE_LENGTH_SETTING },
  },
  {
    files: TEST_CODE_FILES,
    rules: { 'local/no-count-only-assertions': 'error' },
  },
]

function hasScopedFiles(ruleScope) {
  return ruleScope.files.length > 0
}

function productionRuleBlock(ruleScope) {
  return { files: ruleScope.files, ignores: TEST_SOURCE_FILES, rules: ruleScope.rules }
}

const scopedConformanceBlocks =
  CONFORMANCE_RULE_SCOPES.filter(hasScopedFiles).map(productionRuleBlock)
const scopedTestConformanceBlocks = TEST_CONFORMANCE_RULE_SCOPES.filter(hasScopedFiles)

export default defineConfig(
  { ignores: ['dist', 'src-tauri'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        {
          allowConstantExport: true,
          allowExportNames: [
            'useRegisterAiDiffHandler',
            'useAiDiffTrigger',
            'useFkLookup',
            'FkLookupContext',
          ],
        },
      ],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'monaco-sql-languages',
              allowTypeImports: true,
              message: MONACO_SQL_LANGUAGES_ROOT_MESSAGE,
            },
          ],
          patterns: [{ group: [MODULE_CSS_IMPORT_PATTERN], message: MODULE_CSS_MESSAGE }],
        },
      ],
    },
  },
  {
    files: PRODUCTION_SOURCE_FILES,
    ignores: TEST_SOURCE_FILES,
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      local: localRulesPlugin,
    },
  },
  {
    files: TEST_CODE_FILES,
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json', './e2e/tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      local: localRulesPlugin,
    },
  },
  ...scopedConformanceBlocks,
  ...scopedTestConformanceBlocks,
  {
    files: CONSOLE_SINK_FILES,
    rules: { 'no-console': 'off' },
  }
)
