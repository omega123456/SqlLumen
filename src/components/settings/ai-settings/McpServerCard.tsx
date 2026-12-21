import { useState } from 'react'
import { PlugIcon } from '@phosphor-icons/react'
import {
  authenticateMcpServer,
  enableMcpServer,
  refreshMcpServer,
  removeMcpServer,
  selectMcpTools,
  signInMcpServer,
  signOutMcpServer,
  type ConfigureMcpServerRequest,
  type McpAuthentication,
  type McpErrorCode,
  type McpServerSnapshot,
  type SelectMcpToolsRequest,
} from '../../../lib/ai-commands'
import { Button } from '../../common/Button'
import { InfoBar } from '../../common/InfoBar'
import { Switch } from '../../common/Switch'
import { TextInput } from '../../common/TextInput'
import { ConfirmDialog } from '../../dialogs/ConfirmDialog'
import { SettingsExpander } from '../SettingsExpander'
import { McpServerDialog } from './McpServerDialog'
import { McpRow, McpServerTools } from './McpServerTools'
import { allowedToolCount } from './mcp-tools'

const ERROR_LABELS: Record<McpErrorCode, string> = {
  invalidDestination: 'The destination is not a trusted HTTPS address.',
  storage: 'Settings or secure storage are unavailable.',
  authentication: 'Sign in again.',
  authorizationDenied: 'Sign-in was denied. Try signing in again.',
  invalidCallback: 'The sign-in callback was invalid. Try signing in again.',
  invalidMetadata: 'The sign-in metadata could not be verified.',
  registrationUnavailable:
    'This sign-in server doesn’t allow automatic registration. Enter the client ID your administrator registered for SqlLumen.',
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
  'Enabling this server trusts it for every connection. The assistant can send chat text, schema details and query results to this server without asking again. Tools the server adds later start enabled. SqlLumen cannot verify what the server does with that data.'

const REAUTH_ERRORS = new Set<McpErrorCode>([
  'authentication',
  'authorizationDenied',
  'invalidCallback',
])

export type McpAction = () => Promise<McpServerSnapshot[]>

interface ServerActions {
  server: McpServerSnapshot
  run: (action: McpAction, onFailure?: (message: string) => boolean) => Promise<void>
}

interface ServerCardProps extends ServerActions {
  defaultOpen: boolean
  configure: (request: ConfigureMcpServerRequest) => Promise<McpServerSnapshot[]>
  onSaved: (servers: McpServerSnapshot[]) => void
}

function connectionState(server: McpServerSnapshot): string {
  if (server.error === 'registrationUnavailable') return 'Needs a client ID'
  if (server.error) return ERROR_LABELS[server.error]
  if (!server.hasCredential) return 'Not signed in'
  if (!server.connected) return 'Signed in'
  const allowed = allowedToolCount(server)
  const singleTool = server.tools.length === 1
  const toolLabel = singleTool ? 'tool' : 'tools'
  return `Connected · ${allowed} of ${server.tools.length} ${toolLabel} allowed`
}

function signInSummary(auth: McpAuthentication): string {
  if (auth.kind === 'bearer') return 'Bearer token'
  if (auth.kind === 'apiKey') return 'API key'
  const client = auth.clientId ? `client ID: ${auth.clientId}` : 'client registered automatically'
  const issuer = auth.issuer ? `sign-in server: ${auth.issuer}` : 'sign-in server discovered'
  return `Browser sign-in · ${client} · ${issuer}`
}

function SecretField({ server, run }: ServerActions) {
  const [secret, setSecret] = useState('')
  const label = signInSummary(server.destination.authentication)
  const save = async () => {
    await run(() => authenticateMcpServer({ serverId: server.id, secret: secret }))
    setSecret('')
  }
  return (
    <>
      <TextInput
        type="password"
        value={secret}
        fieldWidth="medium"
        autoComplete="off"
        aria-label={`${label} for ${server.destination.name}`}
        placeholder={label}
        onChange={(event) => setSecret(event.target.value)}
        data-testid="mcp-secret-input"
      />
      <Button disabled={secret.trim() === ''} onClick={() => void save()}>
        Save {label.toLowerCase()}
      </Button>
    </>
  )
}

function EnableServer({ server, run }: ServerActions) {
  const [confirming, setConfirming] = useState(false)
  const setEnabled = (enabled: boolean) => {
    setConfirming(false)
    void run(() => enableMcpServer({ serverId: server.id, enabled: enabled }))
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1">
      <span className="text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {connectionState(server)}
      </span>
      <Switch
        checked={server.enabled}
        aria-label={`Enable ${server.destination.name}`}
        onChange={(event) => (event.target.checked ? setConfirming(true) : setEnabled(false))}
      />
      <ConfirmDialog
        isOpen={confirming}
        title={`Trust ${server.destination.name}?`}
        message={ENABLE_DISCLOSURE}
        confirmLabel="Enable server"
        warningText={null}
        onConfirm={() => setEnabled(true)}
        onCancel={() => setConfirming(false)}
      />
    </div>
  )
}

interface SignInProps extends ServerActions {
  onEdit: () => void
  onSignIn: () => void
}

function SignInRow({ server, run, onEdit, onSignIn }: SignInProps) {
  const auth = server.destination.authentication
  const oauth = auth.kind === 'oAuth'
  const failed = server.error !== null && REAUTH_ERRORS.has(server.error)
  const needsBrowser = oauth && (!server.hasCredential || failed)
  const needsSecret = !oauth && !server.hasCredential
  const canRefresh = server.enabled && server.hasCredential
  return (
    <McpRow title="Sign-in" description={signInSummary(auth)}>
      <Button onClick={onEdit}>Edit…</Button>
      {needsBrowser && (
        <Button disabled={server.error === 'registrationUnavailable'} onClick={onSignIn}>
          Sign in with browser
        </Button>
      )}
      {needsSecret && (
        <SecretField key={server.destination.endpoint + auth.kind} server={server} run={run} />
      )}
      {canRefresh && (
        <Button onClick={() => void run(() => refreshMcpServer(server.id))}>Refresh tools</Button>
      )}
      {server.hasCredential && (
        <Button onClick={() => void run(() => signOutMcpServer(server.id))}>Sign out</Button>
      )}
    </McpRow>
  )
}

function ServerWarning({ error, onEdit }: { error: McpErrorCode; onEdit: () => void }) {
  const registration = error === 'registrationUnavailable'
  return (
    <div className="pt-3 pr-4 pb-1 pl-13">
      <InfoBar
        severity="warning"
        polite
        title={registration ? 'Sign-in needs a client ID' : undefined}
        message={ERROR_LABELS[error]}
        actions={
          registration && (
            <Button size="sm" onClick={onEdit}>
              Add client ID
            </Button>
          )
        }
      />
    </div>
  )
}

function ServerToolControls({ server, run }: ServerActions) {
  const [error, setError] = useState<string | null>(null)
  function select(change: SelectMcpToolsRequest) {
    const save = () => {
      setError(null)
      return selectMcpTools(change)
    }
    const showWarning = (message: string) => {
      setError(message)
      return true
    }
    void run(save, showWarning)
  }
  return (
    <>
      {error && (
        <div className="pt-3 pr-4 pb-1 pl-13">
          <InfoBar
            severity="warning"
            polite
            message={error}
            data-testid="mcp-tool-selection-error"
          />
        </div>
      )}
      <McpServerTools server={server} onChange={select} />
    </>
  )
}

const REGISTRATION_FAILURE =
  'The MCP sign-in server refused automatic client registration. Add a client ID.'

export function McpServerCard({ server, run, defaultOpen, configure, onSaved }: ServerCardProps) {
  const [editing, setEditing] = useState(false)
  const [registrationFailed, setRegistrationFailed] = useState(false)
  const display: McpServerSnapshot = registrationFailed
    ? { ...server, error: 'registrationUnavailable' }
    : server
  const edit = () => setEditing(true)
  const handleSignInFailure = (message: string) => {
    if (message !== REGISTRATION_FAILURE) return false
    setRegistrationFailed(true)
    return true
  }
  const save = (servers: McpServerSnapshot[]) => {
    setRegistrationFailed(false)
    setEditing(false)
    onSaved(servers)
  }
  return (
    <SettingsExpander
      icon={PlugIcon}
      title={server.destination.name}
      summary={server.destination.endpoint}
      defaultOpen={defaultOpen}
      testId="mcp-server-card"
      action={<EnableServer server={display} run={run} />}
    >
      {display.error && <ServerWarning error={display.error} onEdit={edit} />}
      <ServerToolControls server={server} run={run} />
      <SignInRow
        server={display}
        run={run}
        onEdit={edit}
        onSignIn={() => void run(() => signInMcpServer(server.id), handleSignInFailure)}
      />
      <McpRow title="Remove server" description="Deletes the server and its stored sign-in.">
        <Button dangerText onClick={() => void run(() => removeMcpServer(server.id))}>
          Remove
        </Button>
      </McpRow>
      {editing && (
        <McpServerDialog
          server={server}
          configure={configure}
          onClose={() => setEditing(false)}
          onSaved={save}
        />
      )}
    </SettingsExpander>
  )
}
