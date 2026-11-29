import { vi } from 'vitest'
import type * as monaco from 'monaco-editor'
import type { DiffEditorProps, DiffOnMount } from '@monaco-editor/react'
import { useCallback } from 'react'
import { DEFAULT_PROPS } from './test-constants'

export async function reportLineChangesFromDiffEditor(
  lineChanges: monaco.editor.ILineChange[]
): Promise<() => void> {
  const reactEditorModule = await import('@monaco-editor/react')
  const OriginalDiffEditor = reactEditorModule.DiffEditor

  function DiffEditorReportingLineChanges(props: DiffEditorProps) {
    const { onMount } = props
    const reportLineChangesOnMount = useCallback<DiffOnMount>(
      (diffEditor, monacoInstance) => {
        diffEditor.getLineChanges = () => lineChanges
        onMount?.(diffEditor, monacoInstance)
      },
      [onMount]
    )
    return <OriginalDiffEditor {...props} onMount={reportLineChangesOnMount} />
  }

  Object.assign(reactEditorModule, { DiffEditor: DiffEditorReportingLineChanges })
  return () => {
    Object.assign(reactEditorModule, { DiffEditor: OriginalDiffEditor })
  }
}

export function setUpDiffOverlayTest(): void {
  DEFAULT_PROPS.onAccept = vi.fn()
  DEFAULT_PROPS.onReject = vi.fn()
}
