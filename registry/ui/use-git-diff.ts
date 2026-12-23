import { createTreeController } from "@ui-sdk/react/tree"
import { useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from "react"

import type { DiffViewController } from "@/components/ui/diff-view-primitive"

/**
 * Scrolls the diff to `currentFile` when the caller changes it, and not when it only echoes the file the diff
 * reported while scrolling: call the returned function with each file the diff reports.
 */
function useOpenCurrentFile(
  controller: DiffViewController,
  currentFile: string | null | undefined,
  known: (path: string) => boolean,
) {
  const shown = useRef<string | null>(null)
  const isKnown = useEffectEvent(known)
  useEffect(() => {
    if (currentFile == null || currentFile === shown.current || !isKnown(currentFile)) return
    shown.current = currentFile
    controller.openFile(currentFile)
  }, [controller, currentFile])
  return (path: string | null) => {
    shown.current = path
  }
}

/**
 * Props that keep a single-selection tree on `value`, as a controlled one would.
 *
 * Perf: a controlled `value` renders every row again when it changes, and the diff changes it on the key that crosses
 * into another file. The tree's controller renders only the two rows that change.
 */
function useTreeSelection(value: string | null, onSelect: (value: string) => void) {
  const [controller] = useState(() => createTreeController())
  const [initial] = useState(value)
  const [, renderAgain] = useReducer((count: number) => count + 1, 0)
  const syncing = useRef(false)
  useLayoutEffect(() => {
    if (controller.getValue() === value) return
    syncing.current = true
    controller.setValue(value)
    syncing.current = false
  })
  return {
    controller,
    defaultValue: initial,
    onValueChange: (next: string | null) => {
      if (syncing.current) return
      renderAgain()
      if (next !== null) onSelect(next)
    },
  }
}

export { useOpenCurrentFile, useTreeSelection }
