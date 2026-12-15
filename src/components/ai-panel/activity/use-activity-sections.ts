import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { activitySections, type ActivitySections } from '../../../stores/ai-store/activity-sections'
import { useAssistantStore } from '../../../stores/ai-store/sessions'

export function useActivitySections(): ActivitySections {
  const slices = useAssistantStore(
    useShallow((state) => ({
      approvals: state.approvals,
      operations: state.operations,
      operationsSince: state.operationsSince,
      connections: state.connections,
      directory: state.directory,
    }))
  )
  return useMemo(() => activitySections(slices), [slices])
}
