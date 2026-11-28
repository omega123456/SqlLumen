/**
 * Pre-setup file: inject jest as a global alias for vi so that jest-canvas-mock
 * (and any other legacy jest-dependent packages) can reference it at module load time.
 *
 * This file must be listed BEFORE src/tests/setup.ts in vitest.config.ts setupFiles.
 */
import { vi } from 'vitest'

// jest-canvas-mock references `jest` at module evaluation time, so it must exist on globalThis.
Object.assign(globalThis, { jest: vi })
