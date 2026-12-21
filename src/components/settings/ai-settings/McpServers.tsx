import { useEffect, useRef, useState } from 'react'
import { InfoIcon, PlusIcon } from '@phosphor-icons/react'
import {
  configureMcpServer,
  listMcpServers,
  type ConfigureMcpServerRequest,
  type McpServerSnapshot,
} from '../../../lib/ai-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { toErrorMessage } from '../../../lib/error-message'
import { Button } from '../../common/Button'
import { InfoBar } from '../../common/InfoBar'
import { McpServerCard, type McpAction } from './McpServerCard'
import { McpServerDialog } from './McpServerDialog'

function reportFailure(failure: unknown): string {
  const message = toErrorMessage(failure)
  logFrontend('warn', `[mcp-settings] ${message}`)
  return message
}

function useMcpServers() {
  const [servers, setServers] = useState<McpServerSnapshot[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pendingAction = useRef<Promise<void> | null>(null)
  useEffect(() => {
    let active = true
    listMcpServers()
      .then((loaded) => {
        if (active) setServers(loaded)
      })
      .catch((failure: unknown) => {
        if (active) setError(reportFailure(failure))
      })
    return () => {
      active = false
    }
  }, [])
  function update(loaded: McpServerSnapshot[]) {
    setServers(loaded)
    setError(null)
  }
  async function reload(message: string | null) {
    try {
      setServers(await listMcpServers())
      setError(message)
    } catch (failure) {
      setError(reportFailure(failure))
    }
  }
  async function applyAction(action: McpAction, onFailure?: (message: string) => boolean) {
    try {
      update(await action())
    } catch (failure) {
      const message = reportFailure(failure)
      await reload(onFailure?.(message) ? null : message)
    }
  }
  async function run(action: McpAction, onFailure?: (message: string) => boolean) {
    if (pendingAction.current) return
    const applied = applyAction(action, onFailure)
    pendingAction.current = applied
    try {
      await applied
    } finally {
      pendingAction.current = null
    }
  }
  async function configure(request: ConfigureMcpServerRequest) {
    await pendingAction.current
    return configureMcpServer(request)
  }
  const dismiss = () => setError(null)
  const retry = () => void reload(null)
  return { servers, error, update, run, configure, dismiss, retry }
}

function PageError({ error, servers, dismiss, retry }: ReturnType<typeof useMcpServers>) {
  if (!error) return null
  return (
    <InfoBar
      severity="error"
      message={error}
      data-testid="mcp-error"
      actions={
        <Button size="sm" onClick={servers ? dismiss : retry}>
          {servers ? 'Dismiss' : 'Retry'}
        </Button>
      }
    />
  )
}

export function McpServers() {
  const page = useMcpServers()
  const { servers, update, run, configure } = page
  const [adding, setAdding] = useState(false)
  const [addedId, setAddedId] = useState<string>()
  function added(loaded: McpServerSnapshot[]) {
    const known = new Set(servers?.map((server) => server.id))
    setAddedId(loaded.find((server) => !known.has(server.id))?.id)
    update(loaded)
    setAdding(false)
  }
  return (
    <div data-testid="settings-ai-mcp" className="text-light-on-surface dark:text-dark-on-surface">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Remote MCP servers give the assistant extra tools. Secrets stay in the system keychain.
        </p>
        <Button
          variant="accent"
          disabled={!servers}
          onClick={() => setAdding(true)}
          data-testid="mcp-add-server-button"
        >
          <PlusIcon size={14} aria-hidden /> Add server
        </Button>
      </div>
      <h3 className="mt-6 mb-2 text-body font-semibold">Servers</h3>
      <div className="flex flex-col gap-1">
        <PageError {...page} />
        {servers?.length === 0 && (
          <p className="text-body text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No servers added yet.
          </p>
        )}
        {servers?.map((server) => (
          <McpServerCard
            key={server.id}
            server={server}
            run={run}
            configure={configure}
            onSaved={update}
            defaultOpen={server.id === addedId}
          />
        ))}
      </div>
      <p className="mt-3 flex items-center gap-2 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <InfoIcon size={14} aria-hidden /> Changes on this page apply right away.
      </p>
      {adding && (
        <McpServerDialog
          server={null}
          configure={configure}
          onClose={() => setAdding(false)}
          onSaved={added}
        />
      )}
    </div>
  )
}
