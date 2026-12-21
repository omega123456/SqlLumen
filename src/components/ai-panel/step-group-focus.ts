import { createContext } from 'react'

export type FocusGroupHeader = () => void

export const StepGroupFocusContext = createContext<FocusGroupHeader | null>(null)
