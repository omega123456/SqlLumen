import { resetModelConnections } from '../../../../components/query-editor/completion-service'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { languages } from 'monaco-editor'
import { registerModelConnection } from '../../../../components/query-editor/completion-service'
import { EntityContextType } from 'dt-sql-parser'
import { TEST_CONNECTION_ID } from '../../../helpers/test-constants'
import {
  getLabel,
  atEndOfLine,
  atEndOf,
  buildSuggestions,
  callService,
  READY_CACHE,
  READY_CACHE_WITH_SCOPED_OBJECTS,
  mockGetCache,
  mockUseSchemaStoreGetState,
  setActiveConnectionDatabase,
  setUpCompletionServiceTest,
} from './test-helpers'

beforeEach(() => {
  setUpCompletionServiceTest()
})
afterEach(() => {
  resetModelConnections()
})

describe('completionService — procedure suggestions', () => {
  it('returns procedures when EntityContextType.PROCEDURE is in syntax', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })
    // Procedures use Module kind per the implementation
    const procItems = items.filter(
      (item) => item.kind === languages.CompletionItemKind.Module && getLabel(item) === 'sp_cleanup'
    )
    expect(procItems.map(getLabel)).toEqual(['sp_cleanup'])
    // FUNCTION should NOT be included
    const fnItems = items.filter(
      (item) =>
        item.kind === languages.CompletionItemKind.Function && getLabel(item) === 'get_user_count'
    )
    expect(fnItems).toEqual([])
  })

  it('supplements CALL suggestions with database names and procedures in the current scope', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_cleanup')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('get_event_total')
  })

  it('scopes CALL suggestions to the selected database while still listing databases', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.PROCEDURE, wordRanges: [] }],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_user_count')
    expect(labels).not.toContain('get_event_total')
  })

  it('prefers the selected database over the active database for CALL suggestions', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)
    setActiveConnectionDatabase('app_db')
    mockUseSchemaStoreGetState().mockReturnValue({
      connectionStates: {
        [TEST_CONNECTION_ID]: {
          selectedNodeId: 'database:analytics_db:analytics_db',
        },
      },
    })

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: [],
      }),
    })
    const labels = items.map(getLabel)

    expect(labels).toContain('sp_archive_events')
    expect(labels).not.toContain('sp_cleanup')
    expect(labels).not.toContain('get_event_total')
  })

  it('supplements CALL suggestions even when the parser provides no procedure syntax context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE_WITH_SCOPED_OBJECTS)

    const items = await callService({
      text: 'CALL ',
      suggestions: buildSuggestions({
        syntax: [],
        keywords: [],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('app_db')
    expect(labels).toContain('analytics_db')
    expect(labels).toContain('sp_cleanup')
    expect(labels).not.toContain('get_user_count')
  })

  it('supplements stored routine body keywords that the parser omits inside BEGIN END blocks', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    const expectedRoutineKeywords = [
      'CONDITION',
      'CONTINUE',
      'DECLARE',
      'ELSEIF',
      'EXIT',
      'ITERATE',
      'LEAVE',
      'LOOP',
      'RESIGNAL',
      'SIGNAL',
      'WHILE',
    ]
    const expectedParserKeywords = ['SELECT', 'SET']

    expect(labels).toEqual(expect.arrayContaining(expectedRoutineKeywords))
    expect(labels).toEqual(expect.arrayContaining(expectedParserKeywords))
  })

  it('does not treat BEGIN inside routine comments as routine-body context', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\n-- BEGIN later\nSELECT ',
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('does not inject routine-body keywords inside nested SQL clause contexts', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SELECT * FROM users WHERE \nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  SELECT * FROM users WHERE '),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['WHERE'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toContain('WHERE')
  })

  it('still detects routine-body context when a comment contains quotes before BEGIN', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: "CREATE PROCEDURE test()\n-- comment with ' quote\nBEGIN\n  SET @value = 'x'\n  DECL\nEND",
      position: atEndOf(
        "CREATE PROCEDURE test()\n-- comment with ' quote\nBEGIN\n  SET @value = 'x'\n  DECL"
      ),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('does not inject routine-body keywords after END closes the routine body', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SELECT 1;\nEND\nSEL',
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).not.toContain('DECLARE')
    expect(labels).not.toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('still supplements DECLARE in procedure bodies after prior semicolon statements', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  SET @value = 1;\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  SET @value = 1;\n  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
    expect(labels).toEqual(expect.arrayContaining(['SELECT', 'SET']))
  })

  it('keeps supplementing DECLARE after END IF inside a procedure body', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const text = [
      'CREATE PROCEDURE test()',
      'BEGIN',
      '  IF 1 = 1 THEN',
      '    SET @value = 1;',
      '  END IF;',
      '  DECL',
      'END',
    ].join('\n')
    const items = await callService({
      text: text,
      position: atEndOfLine(text, '  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('supplements DECLARE when DELIMITER and USE appear before CREATE PROCEDURE', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const text = [
      'USE app_db;',
      'DELIMITER $$',
      'CREATE PROCEDURE test()',
      'BEGIN',
      '  SET @value = 1;',
      '  DECL',
      'END$$',
      'DELIMITER ;',
    ].join('\n')
    const items = await callService({
      text: text,
      position: atEndOfLine(text, '  DECL'),
      suggestions: buildSuggestions({
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('LOOP')
  })

  it('supplements DECLARE in routine body even when parser syntax contexts are non-empty', async () => {
    registerModelConnection({ uri: 'inmemory://model/1', connectionId: TEST_CONNECTION_ID })
    mockGetCache().mockReturnValue(READY_CACHE)

    const items = await callService({
      text: 'CREATE PROCEDURE test()\nBEGIN\n  DECL\nEND',
      position: atEndOf('CREATE PROCEDURE test()\nBEGIN\n  DECL'),
      suggestions: buildSuggestions({
        syntax: [{ syntaxContextType: EntityContextType.COLUMN, wordRanges: [] }],
        keywords: ['SELECT', 'SET'],
      }),
    })

    const labels = items.map(getLabel)

    expect(labels).toContain('DECLARE')
    expect(labels).toContain('SELECT')
    expect(labels).toContain('SET')
  })
})
