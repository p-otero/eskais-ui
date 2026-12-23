import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import type { HandleKind } from "@/components/ui/dj-booth-library"
import { DjBoothMusic, djBoothMusicLabels } from "@/components/ui/dj-booth-music"
import { useDjBoothFolder } from "@/components/ui/use-dj-booth-folder"

const kept = vi.hoisted(() => ({ folder: null as unknown, remembered: [] as unknown[] }))

vi.mock("@/components/ui/dj-booth-library", async (original) => ({
  ...(await original<typeof import("@/components/ui/dj-booth-library")>()),
  recalledFolder: () => Promise.resolve(kept.folder),
  rememberFolder: (handle: unknown) => {
    kept.remembered.push(handle)
    return Promise.resolve()
  },
}))

type Entry = { kind: typeof HandleKind.file; name: string; getFile: () => Promise<File> } | Folder
type Folder = {
  kind: typeof HandleKind.directory
  name: string
  values: () => AsyncGenerator<Entry>
  queryPermission?: () => Promise<PermissionState>
  requestPermission?: () => Promise<PermissionState>
}

const fileEntry = (name: string) => ({
  kind: "file" as const,
  name,
  getFile: vi.fn(() => Promise.resolve(new File(["beat"], name))),
})

function folder(name: string, entries: Entry[], permission?: { query: PermissionState; request: PermissionState }) {
  const handle: Folder = {
    kind: "directory",
    name,
    async *values() {
      for (const entry of entries) yield await Promise.resolve(entry)
    },
  }
  if (permission) {
    handle.queryPermission = vi.fn(() => Promise.resolve(permission.query))
    handle.requestPermission = vi.fn(() => Promise.resolve(permission.request))
  }
  return handle
}

const files = [fileEntry("B_Side.mp3"), fileEntry("notes.txt"), fileEntry(".hidden.mp3"), fileEntry("A_Side.wav")]
const library = folder("Music", [...files, folder("Live", [fileEntry("Encore.flac")])])

beforeEach(() => {
  kept.folder = null
  kept.remembered = []
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test("a person opens a folder: its audio files are listed by title and none is read", async () => {
  vi.stubGlobal(
    "showDirectoryPicker",
    vi.fn(() => Promise.resolve(library)),
  )
  const { result } = renderHook(() => useDjBoothFolder(true))
  expect(result.current.supported).toBe(true)
  act(() => {
    result.current.open()
  })
  await waitFor(() => {
    expect(result.current.phase).toBe("ready")
  })
  expect(result.current.name).toBe("Music")
  expect(result.current.files.map((file) => [file.path, file.title])).toEqual([
    ["A_Side.wav", "A Side"],
    ["B_Side.mp3", "B Side"],
    ["Live/Encore.flac", "Encore"],
  ])
  expect(files.every((file) => file.getFile.mock.calls.length === 0)).toBe(true)
  expect(kept.remembered).toEqual([library])
})

test("a folder from an earlier visit lists at once where the browser still allows it", async () => {
  vi.stubGlobal("showDirectoryPicker", vi.fn())
  kept.folder = folder("Kept", [fileEntry("Old.mp3")], { query: "granted", request: "granted" })
  const { result } = renderHook(() => useDjBoothFolder(true))
  await waitFor(() => {
    expect(result.current.phase).toBe("ready")
  })
  expect(result.current.files.map((file) => file.title)).toEqual(["Old"])
})

test("a folder the browser must ask about again waits for a person's press", async () => {
  vi.stubGlobal("showDirectoryPicker", vi.fn())
  const asked = folder("Kept", [fileEntry("Old.mp3")], { query: "prompt", request: "granted" })
  kept.folder = asked
  const { result } = renderHook(() => useDjBoothFolder(true))
  await waitFor(() => {
    expect(result.current.phase).toBe("ask")
  })
  expect(asked.requestPermission).not.toHaveBeenCalled()
  expect(result.current.files).toEqual([])
  act(() => {
    result.current.reopen()
  })
  await waitFor(() => {
    expect(result.current.phase).toBe("ready")
  })
  expect(asked.requestPermission).toHaveBeenCalledTimes(1)
})

test("where the browser can't open a folder, the panel offers files and drops only", () => {
  const { result } = renderHook(() => useDjBoothFolder(true))
  expect(result.current.supported).toBe(false)
  render(<DjBoothMusic status={{ phase: "idle" }} folder={result.current} labels={djBoothMusicLabels} />)
  expect(screen.queryByRole("button", { name: "Open a music folder" })).toBeNull()
})

test("the panel offers the folder, says nothing is uploaded and counts its records", async () => {
  vi.stubGlobal(
    "showDirectoryPicker",
    vi.fn(() => Promise.resolve(library)),
  )
  const { result } = renderHook(() => useDjBoothFolder(true))
  const { rerender } = render(
    <DjBoothMusic status={{ phase: "idle" }} folder={result.current} labels={djBoothMusicLabels} />,
  )
  expect(screen.getByText(/nothing is uploaded/)).toBeTruthy()
  act(() => {
    screen.getByRole("button", { name: "Open a music folder" }).click()
  })
  await waitFor(() => {
    expect(result.current.phase).toBe("ready")
  })
  rerender(<DjBoothMusic status={{ phase: "idle" }} folder={result.current} labels={djBoothMusicLabels} />)
  expect(screen.getByText("Music: 3 records")).toBeTruthy()
})
