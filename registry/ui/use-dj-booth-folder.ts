import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import {
  directoryPicker,
  folderPermission,
  isDirectoryHandle,
  listFolder,
  recalledFolder,
  rememberFolder,
  FolderAccess,
  type DirectoryHandle,
  type FolderFile,
} from "@/components/ui/dj-booth-library"

/**
 * Where the person's music folder is: none opened, being listed, listed, opened on an earlier visit and waiting for a
 * press to read it again, or failed.
 */
export const FolderPhase = { none: "none", listing: "listing", ready: "ready", ask: "ask", failed: "failed" } as const
export type FolderPhase = (typeof FolderPhase)[keyof typeof FolderPhase]

type BoothFolder = {
  /** Whether this browser can open a folder (Chrome, Edge); elsewhere a dropped folder still works. */
  supported: boolean
  name: string | null
  phase: FolderPhase
  files: readonly FolderFile[]
  /** Opens the folder picker; call it from a press. */
  open: () => void
  /** Asks to read the folder from an earlier visit again; call it from a press. */
  reopen: () => void
}

const noFiles: readonly FolderFile[] = []
const subscribeNever = () => () => undefined
const pickerId = "eskais-dj-booth-music"

/**
 * The person's music folder, through the File System Access API: listed by name when opened, its files read only when
 * the booth asks. The folder is remembered on the device (IndexedDB) and, on a later visit, listed again at once where
 * the browser still allows it, or after a press that asks. Nothing is uploaded.
 */
function useDjBoothFolder(enabled: boolean): BoothFolder {
  const supported = useSyncExternalStore(
    subscribeNever,
    () => directoryPicker() !== null,
    () => false,
  )
  const [phase, setPhase] = useState<FolderPhase>(FolderPhase.none)
  const [files, setFiles] = useState<readonly FolderFile[]>(noFiles)
  const [name, setName] = useState<string | null>(null)
  const handle = useRef<DirectoryHandle | null>(null)
  const listing = useRef(0)

  const list = useCallback(async (folder: DirectoryHandle) => {
    const run = ++listing.current
    handle.current = folder
    setName(folder.name)
    setPhase(FolderPhase.listing)
    try {
      const found = await listFolder(folder)
      if (run !== listing.current) return
      setFiles(found)
      setPhase(FolderPhase.ready)
    } catch {
      if (run === listing.current) setPhase(FolderPhase.failed)
    }
  }, [])

  useEffect(() => {
    if (!enabled || !supported) return
    const unmounted = new AbortController()
    const gone = () => unmounted.signal.aborted
    void (async () => {
      const kept = await recalledFolder()
      if (!kept || gone()) return
      const state = await folderPermission(kept, false)
      if (gone()) return
      if (state === FolderAccess.granted) await list(kept)
      else if (state === FolderAccess.prompt) {
        handle.current = kept
        setName(kept.name)
        setPhase(FolderPhase.ask)
      }
    })()
    return () => {
      unmounted.abort()
    }
  }, [enabled, supported, list])

  const open = useCallback(() => {
    const picker = directoryPicker()
    if (!picker) return
    void picker({ id: pickerId, mode: "read" }).then(
      async (picked) => {
        if (!isDirectoryHandle(picked)) return
        await rememberFolder(picked)
        await list(picked)
      },
      () => undefined,
    )
  }, [list])

  const reopen = useCallback(() => {
    const kept = handle.current
    if (!kept) return
    void folderPermission(kept, true).then(async (state) => {
      if (state === FolderAccess.granted) await list(kept)
    })
  }, [list])

  return { supported: enabled && supported, name, phase, files, open, reopen }
}

export { useDjBoothFolder }
export type { BoothFolder }
