import { updateConnection as updateConnectionIPC } from '../../lib/connection-commands'
import { selectDatabase as selectDatabaseIPC } from '../../lib/query-commands'
import { showErrorToast } from '../toast-store'
import { logFrontendError } from '../../lib/app-log-commands'
import { toErrorMessage } from '../../lib/error-message'
import { formDataFromConnection } from '../../lib/connection-form-data'
import {
  applyProfileDefaultDatabase,
  setSessionDatabase,
} from '../connection-store/connection-reducers'
import { useConnectionStore } from '../connection-store'

interface PendingSwitches {
  count: number
  confirmedDatabase: string | null
}

interface FailedSwitch {
  sessionId: string
  failedDatabase: string
  confirmedDatabase: string | null
}

const pendingSwitchesBySession = new Map<string, PendingSwitches>()

function beginSwitch(sessionId: string, shownDatabase: string | null): PendingSwitches {
  const pending = pendingSwitchesBySession.get(sessionId) ?? {
    count: 0,
    confirmedDatabase: shownDatabase,
  }
  pending.count += 1
  pendingSwitchesBySession.set(sessionId, pending)
  return pending
}

function endSwitch(sessionId: string, pending: PendingSwitches): void {
  pending.count -= 1
  if (pending.count === 0) pendingSwitchesBySession.delete(sessionId)
}

function rollBackSwitch({ sessionId, failedDatabase, confirmedDatabase }: FailedSwitch): void {
  const active = useConnectionStore.getState().activeConnections[sessionId]
  if (active?.sessionDatabase !== failedDatabase) return
  useConnectionStore.setState((state) =>
    setSessionDatabase(state, { sessionId: sessionId, sessionDatabase: confirmedDatabase })
  )
}

export async function setActiveDatabase(sessionId: string, databaseName: string): Promise<void> {
  const active = useConnectionStore.getState().activeConnections[sessionId]
  const trimmedName = databaseName.trim()
  const currentSessionDatabase = active?.sessionDatabase ?? active?.profile.defaultDatabase ?? null

  if (!active) return
  if (!trimmedName) return
  if (currentSessionDatabase === trimmedName) return

  const pending = beginSwitch(sessionId, currentSessionDatabase)
  useConnectionStore.setState((state) =>
    setSessionDatabase(state, { sessionId: sessionId, sessionDatabase: trimmedName })
  )

  try {
    await selectDatabaseIPC(sessionId, trimmedName)
    pending.confirmedDatabase = trimmedName
  } catch (error) {
    const message = toErrorMessage(error)
    showErrorToast('Failed to switch database', message)
    rollBackSwitch({
      sessionId: sessionId,
      failedDatabase: trimmedName,
      confirmedDatabase: pending.confirmedDatabase,
    })
  } finally {
    endSwitch(sessionId, pending)
  }
}

export async function updateDefaultDatabase(
  sessionId: string,
  newDefaultDb: string | null
): Promise<void> {
  const active = useConnectionStore.getState().activeConnections[sessionId]
  if (!active) {
    return
  }

  const profileId = active.profile.id
  const originalDefault = active.profile.defaultDatabase
  const updatedProfile = { ...active.profile, defaultDatabase: newDefaultDb }

  useConnectionStore.setState((state) => applyProfileDefaultDatabase(state, updatedProfile))

  try {
    await updateConnectionIPC(profileId, formDataFromConnection(updatedProfile))
  } catch (error) {
    logFrontendError('Failed to persist defaultDatabase change:', error)
    const message = toErrorMessage(error)
    showErrorToast('Failed to save default database', message)
    const revertedProfile = { ...updatedProfile, defaultDatabase: originalDefault }
    const current = useConnectionStore.getState().activeConnections[sessionId]
    if (current) {
      useConnectionStore.setState((state) => applyProfileDefaultDatabase(state, revertedProfile))
    }
  }
}
