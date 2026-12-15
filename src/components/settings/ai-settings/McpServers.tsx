import { useCallback, useEffect, useState } from 'react'
import { Globe, Key, Wrench } from '@phosphor-icons/react'
import {
  authenticateMcpServer,
  configureMcpServer,
  enableMcpServer,
  listMcpServers,
  removeMcpServer,
  selectMcpTool,
  signInMcpServer,
  signOutMcpServer,
  refreshMcpServer,
  type McpAuthentication,
  type McpErrorCode,
  type McpServerSnapshot,
} from '../../../lib/ai-commands'
import { logFrontend } from '../../../lib/app-log-commands'
import { toErrorMessage } from '../../../lib/error-message'
import {
  ASSISTANT_ACCENT_ICON,
  ASSISTANT_BAND,
  ASSISTANT_META,
  ASSISTANT_SETTING_HINT,
  ASSISTANT_SETTING_ROW,
  ASSISTANT_SUBTLE_TEXT,
} from '../../../lib/class-names-assistant'
import { Button } from '../../common/Button'
import { InfoBar } from '../../common/InfoBar'
import { Switch } from '../../common/Switch'
import { TextInput } from '../../common/TextInput'
import { ConfirmDialog } from '../../dialogs/ConfirmDialog'
import { SettingsSection } from '../SettingsSection'
import { McpServerTools } from './McpServerTools'
import { AddMcpServerForm } from './AddMcpServerForm'

type AuthKind = McpAuthentication['kind']

const AUTH_LABELS: Record<AuthKind, string> = {
  oAuth: 'OAuth',
  bearer: 'Bearer token',
  apiKey: 'API key',
}

const ERROR_LABELS: Record<McpErrorCode, string> = {
  invalidDestination: 'The destination is not a trusted HTTPS address.',
  storage: 'Settings or secure storage are unavailable.',
  authentication: 'Sign in again.',
  authorizationDenied: 'Sign-in was denied. Try signing in again.',
  invalidCallback: 'The sign-in callback was invalid. Try signing in again.',
  invalidMetadata: 'The sign-in metadata could not be verified.',
  registrationUnavailable: 'The sign-in server needs a client ID. Add the server again with one.',
  unavailable: 'The server is unavailable.',
  incompleteDiscovery: 'The tool list was incomplete. Refresh the tools.',
  invalidArguments: 'A tool call did not match the current tool schema.',
  invalidated: 'The tool list changed. Refresh the tools.',
  timedOut: 'The server did not answer in time.',
  unconfirmed: 'Delivery of the last call is unconfirmed.',
  sessionExpired: 'The server session expired.',
  remote: 'The server reported an error.',
  cancelled: 'The request was stopped.',
}

const ENABLE_DISCLOSURE =
  'Enabling this server trusts it for every connection. The assistant may send it chat text, schema details and query results without asking again. Tools the server adds later start enabled. SqlLumen cannot verify what the server does with that data.'

type McpAction = () => Promise<McpServerSnapshot[]>

function useMcpServers() {
  const [servers, setServers] = useState<McpServerSnapshot[]>([])
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (action: McpAction) => {
    try {
      setServers(await action())
      setError(null)
    } catch (failure) {
      const message = toErrorMessage(failure)
      logFrontend('warn', `[mcp-settings] ${message}`)
      setError(message)
      setServers(await listMcpServers().catch(() => []))
    }
  }, [])
  useEffect(() => {
    let active = true
    listMcpServers()
      .then((loaded) => {
        if (active) setServers(loaded)
      })
      .catch((failure: unknown) => {
        if (active) setError(toErrorMessage(failure))
      })
    return () => {
      active = false
    }
  }, [])
  return { servers: servers, error: error, run: run, dismissError: () => setError(null) }
}

function connectionState(server: McpServerSnapshot): string {
  if (server.connected) return 'Connected'
  if (server.hasCredential) return 'Signed in'
  return 'Not signed in'
}

interface ServerCardProps {
  server: McpServerSnapshot
  run: (action: McpAction) => Promise<void>
}

function SecretField({ server, run }: ServerCardProps) {
  const [secret, setSecret] = useState('')
  const label = AUTH_LABELS[server.destination.authentication.kind]
  const save = async () => {
    await run(() => authenticateMcpServer({ serverId: server.id, secret: secret }))
    setSecret('')
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TextInput
        type="password"
        value={secret}
        aria-label={`${label} for ${server.destination.name}`}
        placeholder={label}
        onChange={(event) => setSecret(event.target.value)}
        data-testid="mcp-secret-input"
      />
      <Button size="sm" disabled={secret.trim() === ''} onClick={() => void save()}>
        Save {label.toLowerCase()}
      </Button>
    </div>
  )
}

const REAUTH_ERRORS = new Set<McpErrorCode>([
  'authentication',
  'authorizationDenied',
  'invalidCallback',
])

function AuthenticationRow({ server, run }: ServerCardProps) {
  const kind = server.destination.authentication.kind
  const signedIn = server.hasCredential
  const needsFreshOAuth =
    kind === 'oAuth' && (!signedIn || (server.error !== null && REAUTH_ERRORS.has(server.error)))
  return (
    <div className="flex flex-col gap-2">
      <div className={ASSISTANT_META}>
        <Key size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span>Authentication: {AUTH_LABELS[kind]}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {needsFreshOAuth && (
          <Button size="sm" onClick={() => void run(() => signInMcpServer(server.id))}>
            Sign in with browser
          </Button>
        )}
        {!signedIn && kind !== 'oAuth' && <SecretField server={server} run={run} />}
        {signedIn && (
          <Button size="sm" onClick={() => void run(() => signOutMcpServer(server.id))}>
            Sign out
          </Button>
        )}
        <Button size="sm" onClick={() => void run(() => refreshMcpServer(server.id))}>
          Refresh tools
        </Button>
        <Button size="sm" dangerText onClick={() => void run(() => removeMcpServer(server.id))}>
          Remove
        </Button>
      </div>
    </div>
  )
}

function EnableRow({ server, run }: ServerCardProps) {
  const [confirming, setConfirming] = useState(false)
  const setEnabled = (enabled: boolean) =>
    void run(() => enableMcpServer({ serverId: server.id, enabled: enabled }))
  const kind = AUTH_LABELS[server.destination.authentication.kind]
  return (
    <div className={ASSISTANT_BAND}>
      <label className={ASSISTANT_SETTING_ROW}>
        <span>
          Enable server
          <small className={ASSISTANT_SETTING_HINT}>
            {connectionState(server)} · {kind}
          </small>
        </span>
        <Switch
          checked={server.enabled}
          aria-label={`Enable ${server.destination.name}`}
          onChange={(event) => (event.target.checked ? setConfirming(true) : setEnabled(false))}
        />
      </label>
      <ConfirmDialog
        isOpen={confirming}
        title={`Trust ${server.destination.name}?`}
        message={ENABLE_DISCLOSURE}
        confirmLabel="Enable server"
        onConfirm={() => {
          setConfirming(false)
          setEnabled(true)
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}

function ServerCard({ server, run }: ServerCardProps) {
  return (
    <section
      className="flex flex-col gap-3 rounded-card border border-light-stroke-card bg-light-surface-container p-3.5 dark:border-dark-stroke-card dark:bg-dark-surface-container"
      aria-label={server.destination.name}
      data-testid="mcp-server-card"
    >
      <strong className="font-semibold">{server.destination.name}</strong>
      <div className={ASSISTANT_META}>
        <Globe size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
        <span className="wrap-anywhere">{server.destination.endpoint}</span>
      </div>
      {server.error && <InfoBar severity="warning" polite message={ERROR_LABELS[server.error]} />}
      <EnableRow server={server} run={run} />
      <p className={ASSISTANT_SUBTLE_TEXT}>
        Enabled tools can receive chat and query data without asking again. New tools start enabled.
      </p>
      <McpServerTools
        server={server}
        disabled={!server.enabled}
        onChange={(change) =>
          void run(() =>
            selectMcpTool({ serverId: server.id, name: change.name, enabled: change.enabled })
          )
        }
      />
      <AuthenticationRow server={server} run={run} />
    </section>
  )
}

export function McpServers({ aiEnabled }: { aiEnabled: boolean }) {
  const { servers, error, run, dismissError } = useMcpServers()
  return (
    <SettingsSection
      title="External tools (MCP)"
      description="Remote MCP servers over HTTPS. Signing in is separate from enabling a server. Enabled servers apply to every connection."
    >
      <div className="flex flex-col gap-3" data-testid="settings-ai-mcp">
        <div className={ASSISTANT_META}>
          <Wrench size={14} className={ASSISTANT_ACCENT_ICON} aria-hidden />
          <span>OAuth, bearer token or API key. Secrets stay in the system keychain.</span>
        </div>
        {error && (
          <InfoBar
            severity="error"
            message={error}
            data-testid="mcp-error"
            actions={
              <Button size="sm" onClick={dismissError}>
                Dismiss
              </Button>
            }
          />
        )}
        {servers.map((server) => (
          <ServerCard key={server.id} server={server} run={run} />
        ))}
        <AddMcpServerForm
          disabled={!aiEnabled}
          onAdd={(destination) =>
            run(() => configureMcpServer({ serverId: null, destination: destination }))
          }
        />
      </div>
    </SettingsSection>
  )
}
