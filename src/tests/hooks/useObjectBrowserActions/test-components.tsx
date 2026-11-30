import {
  useObjectBrowserActions,
  type UseObjectBrowserActionsReturn,
} from '../../../hooks/useObjectBrowserActions'
import { CONN_ID } from './test-constants'

export function TestHarness({
  onResult,
}: {
  onResult: (result: UseObjectBrowserActionsReturn) => void
}) {
  const result = useObjectBrowserActions(CONN_ID)
  onResult(result)
  return <>{result.dialogs}</>
}
