import { describe, expect, it, vi } from 'vitest'
import type { EditorMySQLWorker } from '../../workers/editor-mysql-worker'

const mockStart = vi.fn()

vi.mock('monaco-editor/editor/editor.worker.start.js', () => ({
  start: mockStart,
}))

vi.mock('monaco-sql-languages/esm/languages/mysql/mysqlWorker.js', () => ({
  MySQLWorker: class {
    parser: unknown = null
  },
}))

async function startWorker(): Promise<EditorMySQLWorker> {
  const originalOnMessage = self.onmessage
  await import('../../workers/mysql-language.worker')
  self.onmessage?.(new MessageEvent('message'))
  self.onmessage = originalOnMessage
  const createWorker = mockStart.mock.calls[0][0] as (workerContext: unknown) => EditorMySQLWorker
  return createWorker({})
}

describe('mysql-language.worker', () => {
  it('starts the language worker with the editor MySQL parser', async () => {
    const worker = await startWorker()

    const [statement] = await worker.classifyIdentifiers('SELECT t.active FROM settings t')

    expect(mockStart).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    expect(statement.qualifiedColumns[0].column.name).toBe('active')
  })
})
