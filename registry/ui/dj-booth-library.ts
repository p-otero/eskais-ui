import { audioTypes, titleOf } from "@/components/ui/dj-booth-reader"
import { isRecord } from "@/lib/narrow"

/** Why a record from a URL didn't join the crate before it could be decoded. */
export const FetchFailure = {
  unreachable: "unreachable",
  refused: "refused",
  tooLarge: "too-large",
  timeout: "timeout",
  notAudio: "not-audio",
} as const
export type FetchFailure = (typeof FetchFailure)[keyof typeof FetchFailure]

/** The longest an agent's add waits for its file, and the biggest file it takes. */
const fetchLimits = { timeoutMs: 60_000, maxBytes: 150 * 1024 * 1024 } as const

/** A track an app or agent adds by URL that couldn't be read, with why for an agent. */
class TrackFetchError extends Error {
  override name = "TrackFetchError"
  readonly failure: FetchFailure
  constructor(failure: FetchFailure, message: string) {
    super(message)
    this.failure = failure
  }
}

/** A URL an agent can add a record from, or why not. */
function trackUrlOf(value: unknown): URL | string {
  if (typeof value !== "string" || value.trim() === "") return "takes the URL of an audio file"
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return `takes a full URL like "https://example.com/track.mp3", not "${value}"`
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return `takes an http or https URL, not a ${url.protocol.replace(/:$/, "")} one`
  }
  return url
}

/** A title from a URL's last part: `…/Deep_House_Groove.mp3` is "Deep House Groove". */
function titleOfUrl(url: URL) {
  const last = url.pathname.split("/").findLast((part) => part !== "") ?? url.hostname
  let name = last
  try {
    name = decodeURIComponent(last)
  } catch {
    name = last
  }
  return titleOf(name)
}

const megabytes = (bytes: number) => `${String(Math.round(bytes / 1024 / 1024))} MB`

async function readCapped(response: Response, maxBytes: number) {
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array(await response.arrayBuffer())
  const parts: Uint8Array[] = []
  let length = 0
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read a chunk at a time, in order
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > maxBytes) break
    parts.push(value)
  }
  if (length > maxBytes) {
    await reader.cancel()
    throw new TrackFetchError(FetchFailure.tooLarge, `is over the ${megabytes(maxBytes)} limit`)
  }
  const bytes = new Uint8Array(length)
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

/**
 * Fetches an audio file from a URL the page can read (its server allows it with CORS), as a `File` named after the
 * URL, within `fetchLimits`. Sends no cookies. Throws a `TrackFetchError` that says why for an agent.
 */
async function fetchTrack(url: URL, limits: { timeoutMs: number; maxBytes: number } = fetchLimits): Promise<File> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, limits.timeoutMs)
  try {
    let response: Response
    try {
      response = await fetch(url, { credentials: "omit", mode: "cors", signal: controller.signal })
    } catch {
      if (controller.signal.aborted) {
        throw new TrackFetchError(FetchFailure.timeout, `didn't answer within ${String(limits.timeoutMs / 1000)} s`)
      }
      throw new TrackFetchError(
        FetchFailure.unreachable,
        "couldn't be fetched: the server is unreachable or doesn't let this page read it (CORS)",
      )
    }
    if (!response.ok) throw new TrackFetchError(FetchFailure.refused, `answered ${String(response.status)}`)
    const type = response.headers.get("content-type") ?? ""
    if (/^(text\/|application\/(json|xml|xhtml))/i.test(type)) {
      throw new TrackFetchError(FetchFailure.notAudio, `is ${type.split(";")[0] ?? type}, not audio`)
    }
    const declared = Number(response.headers.get("content-length"))
    if (Number.isFinite(declared) && declared > limits.maxBytes) {
      throw new TrackFetchError(
        FetchFailure.tooLarge,
        `is ${megabytes(declared)}, over the ${megabytes(limits.maxBytes)} limit`,
      )
    }
    const bytes = await readCapped(response, limits.maxBytes)
    const name = url.pathname.split("/").findLast((part) => part !== "") ?? url.hostname
    return new File([bytes], name, { type: type || "application/octet-stream" })
  } catch (error) {
    if (error instanceof TrackFetchError) throw error
    if (controller.signal.aborted) {
      throw new TrackFetchError(FetchFailure.timeout, `didn't arrive within ${String(limits.timeoutMs / 1000)} s`)
    }
    throw new TrackFetchError(FetchFailure.unreachable, "stopped arriving before its end")
  } finally {
    clearTimeout(timer)
  }
}

/** Where a record a person, the app or an agent adds comes from. */
export const RecordOrigin = { file: "file", url: "url", folder: "folder" } as const
export type RecordOrigin = (typeof RecordOrigin)[keyof typeof RecordOrigin]

/** Where a record that isn't in the crate yet is: only listed, being read, or failed. */
export const RecordPhase = { unread: "unread", reading: "reading", failed: "failed" } as const
export type RecordPhase = (typeof RecordPhase)[keyof typeof RecordPhase]

/** `FileSystemHandle.kind`, by name. */
export const HandleKind = { file: "file", directory: "directory" } as const
export type HandleKind = (typeof HandleKind)[keyof typeof HandleKind]

/** `PermissionState`, by name: whether the page may read a folder. */
export const FolderAccess = { granted: "granted", prompt: "prompt", denied: "denied" } as const
export type FolderAccess = (typeof FolderAccess)[keyof typeof FolderAccess]

const reading = { mode: "read" } as const

type FileHandle = { kind: typeof HandleKind.file; name: string; getFile: () => Promise<File> }

type PermissionAsk = (descriptor: typeof reading) => Promise<PermissionState>

/** A folder a person opened, as the File System Access API hands it. */
type DirectoryHandle = {
  kind: typeof HandleKind.directory
  name: string
  values: () => AsyncIterable<unknown>
  queryPermission?: PermissionAsk
  requestPermission?: PermissionAsk
}

type DirectoryPicker = (options: { id: string } & typeof reading) => Promise<unknown>

const isFileHandle = (value: unknown): value is FileHandle =>
  isRecord(value) &&
  value.kind === HandleKind.file &&
  typeof value.name === "string" &&
  typeof value.getFile === "function"

const isDirectoryHandle = (value: unknown): value is DirectoryHandle =>
  isRecord(value) &&
  value.kind === HandleKind.directory &&
  typeof value.name === "string" &&
  typeof value.values === "function"

const isPicker = (value: unknown): value is DirectoryPicker => typeof value === "function"

/** The browser's folder picker (Chrome, Edge), or null where there is none. */
function directoryPicker(): DirectoryPicker | null {
  const picker: unknown = typeof window === "undefined" ? undefined : Reflect.get(window, "showDirectoryPicker")
  return isPicker(picker) ? picker : null
}

/** A record in a person's folder, listed by name and read only when it's loaded or asked for. */
type FolderFile = { id: string; title: string; path: string; file: () => Promise<File> }

const extensions = audioTypes.filter((type) => type.startsWith("."))
const isAudioName = (name: string) => extensions.some((extension) => name.toLowerCase().endsWith(extension))

/** The most files and the deepest folders `listFolder` reads, so a whole disk can't stall the page. */
const folderLimits = { files: 5000, depth: 8 } as const

/** Every audio file under a folder, by path, without opening one; hidden entries are skipped. */
async function listFolder(root: DirectoryHandle, limits: { files: number; depth: number } = folderLimits) {
  const found: FolderFile[] = []
  const walk = async (folder: DirectoryHandle, path: string, depth: number) => {
    for await (const entry of folder.values()) {
      if (found.length >= limits.files) return
      if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.startsWith(".")) continue
      const at = path === "" ? entry.name : `${path}/${entry.name}`
      if (isFileHandle(entry) && isAudioName(entry.name)) {
        found.push({ id: `folder:${at}`, title: titleOf(entry.name), path: at, file: () => entry.getFile() })
      } else if (isDirectoryHandle(entry) && depth < limits.depth) {
        await walk(entry, at, depth + 1)
      }
    }
  }
  await walk(root, "", 0)
  return found.toSorted((a, b) => a.path.localeCompare(b.path))
}

const databaseName = "eskais-dj-booth"
const storeName = "folders"
const folderKey = "music"

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null)
  return new Promise((resolve) => {
    const request = indexedDB.open(databaseName, 1)
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(storeName)
    })
    request.addEventListener("success", () => {
      resolve(request.result)
    })
    request.addEventListener("error", () => {
      resolve(null)
    })
  })
}

async function storeRequest<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await openDatabase()
  if (!database) return null
  try {
    return await new Promise<T | null>((resolve) => {
      const request = run(database.transaction(storeName, mode).objectStore(storeName))
      request.addEventListener("success", () => {
        resolve(request.result)
      })
      request.addEventListener("error", () => {
        resolve(null)
      })
    })
  } catch {
    return null
  } finally {
    database.close()
  }
}

/** Keeps the folder a person opened on this device, so a later visit can ask to open it again. */
async function rememberFolder(folder: DirectoryHandle) {
  await storeRequest("readwrite", (store) => store.put(folder, folderKey))
}

/** The folder a person opened on an earlier visit, if the browser kept it. */
async function recalledFolder(): Promise<DirectoryHandle | null> {
  const kept = await storeRequest<unknown>("readonly", (store) => store.get(folderKey))
  return isDirectoryHandle(kept) ? kept : null
}

/** Whether the page may still read a folder: granted, to ask on a press, or not at all. */
async function folderPermission(folder: DirectoryHandle, ask: boolean): Promise<PermissionState> {
  const check = ask ? folder.requestPermission : folder.queryPermission
  if (!check) return FolderAccess.granted
  try {
    return await check.call(folder, reading)
  } catch {
    return FolderAccess.denied
  }
}

export {
  directoryPicker,
  fetchLimits,
  fetchTrack,
  folderLimits,
  folderPermission,
  isAudioName,
  isDirectoryHandle,
  listFolder,
  recalledFolder,
  rememberFolder,
  titleOfUrl,
  trackUrlOf,
  TrackFetchError,
}
export type { DirectoryHandle, FolderFile }
