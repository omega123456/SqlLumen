import {
  useObjectBrowserActions,
  type UseObjectBrowserActionsReturn,
} from '../../../hooks/useObjectBrowserActions'
import { CONN_ID } from './test-constants'

/**
 * Wrapper component that renders the dialogs returned by the hook
 * and exposes the hook return via a ref-like callback.
 */
export function TestHarness({
  onResult,
}: {
  onResult: (result: UseObjectBrowserActionsReturn) => void
}) {
  const result = useObjectBrowserActions(CONN_ID)
  onResult(result)
  return <>{result.dialogs}</>
}
