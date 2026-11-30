import { vi } from 'vitest'

// jest-canvas-mock (imported by setup.ts) reads a global `jest` at module evaluation time.
Object.assign(globalThis, { jest: vi })
