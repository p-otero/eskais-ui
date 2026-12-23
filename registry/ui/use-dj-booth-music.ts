import { useCallback, useMemo, useRef, useState } from "react"

import type { Track } from "@/components/ui/dj-booth-engine"
import {
  fetchTrack,
  titleOfUrl,
  TrackFetchError,
  FetchFailure,
  RecordOrigin,
  RecordPhase,
  type FolderFile,
} from "@/components/ui/dj-booth-library"
import { createBeatReader, readTrack, ReadFailure, type BeatReader } from "@/components/ui/dj-booth-reader"

/** Why a record didn't join the crate: it couldn't be fetched, decoded, or had no steady beat. */
type MusicFailure = ReadFailure | FetchFailure

type MusicFailed = { name: string; failure: MusicFailure; reason: string }

/** Whether a person's files are being read, or how the last ones went. */
export const MusicPhase = { idle: "idle", reading: "reading", done: "done" } as const
export type MusicPhase = (typeof MusicPhase)[keyof typeof MusicPhase]

/** What reading a person's files came to: how many are still being read, and the last batch's outcome. */
type MusicStatus =
  | { phase: typeof MusicPhase.idle }
  | { phase: typeof MusicPhase.reading; count: number }
  | { phase: typeof MusicPhase.done; added: readonly string[]; failed: readonly MusicFailed[] }

/** A record asked for by URL or from the folder, while it's read or after it failed, for an agent. */
type MusicJob = {
  id: string
  title: string
  from: Exclude<RecordOrigin, typeof RecordOrigin.file>
  phase: Exclude<RecordPhase, typeof RecordPhase.unread>
  reason: string | null
}

/** A record in the person's folder that isn't in the crate yet: listed by title, read on demand. */
type ShelfRecord = { id: string; title: string; phase: RecordPhase; reason: string | null }

/** How a read the app or agent asked for ended. */
type MusicOutcome = { track: Track } | { title: string; reason: string }

/** A read the app or agent asked for: the title it reads under, or why it can't start. */
type MusicRequest = { title: string } | { refused: string }

type DjBoothMusic = {
  tracks: readonly Track[]
  status: MusicStatus
  add: (files: readonly File[]) => void
  /** Fetches an audio file from a URL and reads it into the crate; `onDone` hears how it ended. */
  addUrl: (url: URL, title: string | undefined, onDone?: (outcome: MusicOutcome) => void) => MusicRequest
  /** Reads a record from the person's folder into the crate, by its id; `onDone` hears how it ended. */
  read: (id: string, onDone?: (outcome: MusicOutcome) => void) => MusicRequest
  /** The folder's records not read yet. */
  shelf: readonly ShelfRecord[]
  jobs: readonly MusicJob[]
}

type Source =
  | { kind: typeof RecordOrigin.file; file: File }
  | { kind: typeof RecordOrigin.url; url: URL; title: string }
  | { kind: typeof RecordOrigin.folder; entry: FolderFile }

type Listener = (outcome: MusicOutcome) => void

const failureReasons: Record<ReadFailure, string> = {
  [ReadFailure.unreadable]: "isn't audio this browser can decode",
  [ReadFailure.noBeat]: "has no steady beat to mix on",
}

const longestQueue = 8
const keptFailures = 5
const noFolder: readonly FolderFile[] = []

const uniqueTitle = (title: string, taken: ReadonlySet<string>) => {
  if (!taken.has(title.toLowerCase())) return title
  let count = 2
  while (taken.has(`${title} (${String(count)})`.toLowerCase())) count += 1
  return `${title} (${String(count)})`
}

const urlId = (url: URL) => `url:${url.href}`

const jobId = (source: Source) =>
  source.kind === RecordOrigin.url ? urlId(source.url) : source.kind === RecordOrigin.folder ? source.entry.id : null

async function fileOf(source: Source): Promise<{ file: File } | { failure: MusicFailure; reason: string }> {
  if (source.kind === RecordOrigin.file) return { file: source.file }
  if (source.kind === RecordOrigin.folder) {
    try {
      return { file: await source.entry.file() }
    } catch {
      return {
        failure: FetchFailure.unreachable,
        reason: "couldn't be opened: the folder moved or its permission ended",
      }
    }
  }
  try {
    return { file: await fetchTrack(source.url) }
  } catch (error) {
    return error instanceof TrackFetchError
      ? { failure: error.failure, reason: error.message }
      : { failure: FetchFailure.unreachable, reason: "couldn't be fetched" }
  }
}

/**
 * The records a person, the app or an agent adds: files from the device, audio from a URL, or records from the
 * person's music folder (`folder`), read only when asked. Each is decoded at `sampleRate` and its beat found, one at a
 * time, then it joins `tracks` under a title no other record in `crate` has. A file already added is skipped. It is
 * read with `reader` where one is given (the booth's, which stays open), else with one of its own for each batch.
 */
function useDjBoothMusic(
  crate: readonly Track[],
  sampleRate: number,
  reader?: BeatReader | null,
  folder: readonly FolderFile[] = noFolder,
): DjBoothMusic {
  const [tracks, setTracks] = useState<readonly Track[]>([])
  const [status, setStatus] = useState<MusicStatus>({ phase: MusicPhase.idle })
  const [jobs, setJobs] = useState<readonly MusicJob[]>([])
  const [folderRead, setFolderRead] = useState<ReadonlySet<string>>(new Set())
  const queue = useRef(Promise.resolve())
  const pending = useRef(0)
  const own = useRef<Track[]>([])
  const asked = useRef(new Map<string, MusicJob>())
  const fromFolder = useRef(new Map<string, string>())
  const listeners = useRef(new Map<string, Listener[]>())

  const showJobs = useCallback(() => {
    const all = [...asked.current.values()]
    const failed = all.filter((job) => job.phase === RecordPhase.failed).slice(-keptFailures)
    setJobs([...all.filter((job) => job.phase === RecordPhase.reading), ...failed])
  }, [])

  const settle = useCallback(
    (id: string, outcome: MusicOutcome, folderRecord: boolean) => {
      if ("track" in outcome) {
        asked.current.delete(id)
        if (folderRecord) {
          fromFolder.current.set(id, outcome.track.id)
          setFolderRead(new Set(fromFolder.current.keys()))
        }
      } else {
        const job = asked.current.get(id)
        if (job) asked.current.set(id, { ...job, phase: RecordPhase.failed, reason: outcome.reason })
      }
      showJobs()
      const waiting = listeners.current.get(id) ?? []
      listeners.current.delete(id)
      for (const listener of waiting) listener(outcome)
    },
    [showJobs],
  )

  const enqueue = useCallback(
    (sources: readonly Source[]) => {
      if (sources.length === 0) return
      pending.current += sources.length
      setStatus({ phase: MusicPhase.reading, count: pending.current })
      queue.current = queue.current.then(async () => {
        const batch = reader ?? createBeatReader()
        const added: Track[] = []
        const failed: MusicFailed[] = []
        for (const source of sources) {
          // oxlint-disable-next-line no-await-in-loop -- one track at a time, so a folder never holds every decoded file at once
          const opened = await fileOf(source)
          const known = [...crate, ...own.current]
          const file = "file" in opened ? opened.file : null
          const seen = file
            ? known.find((track) => track.id.startsWith(`file:${file.name}:${String(file.size)}:`))
            : undefined
          // oxlint-disable-next-line no-await-in-loop -- as above
          const result = file && !seen ? await readTrack(file, sampleRate, batch) : null
          pending.current -= 1
          const id = jobId(source)
          const title =
            source.kind === RecordOrigin.file
              ? source.file.name
              : source.kind === RecordOrigin.url
                ? source.title
                : source.entry.title
          let outcome: MusicOutcome
          if (result && "track" in result) {
            const taken = new Set(known.map((track) => track.title.toLowerCase()))
            const named = source.kind === RecordOrigin.url ? source.title : result.track.title
            const track = {
              ...result.track,
              ...(source.kind === RecordOrigin.url ? { id: urlId(source.url) } : {}),
              title: uniqueTitle(named, taken),
            }
            added.push(track)
            own.current = [...own.current, track]
            setTracks(own.current)
            outcome = { track }
          } else if (seen) {
            outcome = { track: seen }
          } else {
            const failure = result ? result.failure : "failure" in opened ? opened.failure : ReadFailure.unreadable
            const reason = result ? failureReasons[result.failure] : "reason" in opened ? opened.reason : ""
            failed.push({ name: source.kind === RecordOrigin.file ? source.file.name : title, failure, reason })
            outcome = { title, reason }
          }
          if (id) settle(id, outcome, source.kind === RecordOrigin.folder)
          if (pending.current > 0) setStatus({ phase: MusicPhase.reading, count: pending.current })
        }
        if (!reader) batch.close()
        if (pending.current === 0)
          setStatus({ phase: MusicPhase.done, added: added.map((track) => track.title), failed })
      })
    },
    [crate, sampleRate, reader, settle],
  )

  const add = useCallback(
    (files: readonly File[]) => {
      enqueue(files.map((file) => ({ kind: RecordOrigin.file, file })))
    },
    [enqueue],
  )

  const waiting = () => [...asked.current.values()].filter((job) => job.phase === RecordPhase.reading).length

  const listen = (id: string, onDone: Listener | undefined) => {
    if (onDone) listeners.current.set(id, [...(listeners.current.get(id) ?? []), onDone])
  }

  const start = (job: MusicJob, source: Source, onDone: Listener | undefined): MusicRequest => {
    if (waiting() >= longestQueue) {
      return { refused: `already has ${String(longestQueue)} records waiting to be read: try again once they're in` }
    }
    listen(job.id, onDone)
    asked.current.set(job.id, job)
    showJobs()
    enqueue([source])
    return { title: job.title }
  }

  const addUrl = (url: URL, title: string | undefined, onDone?: Listener): MusicRequest => {
    const id = urlId(url)
    const there = [...crate, ...own.current].find((track) => track.id === id)
    if (there) return { refused: `already has ${url.href} in the crate, as "${there.title}"` }
    if (asked.current.get(id)?.phase === RecordPhase.reading) return { refused: `is already reading ${url.href}` }
    const named = title?.trim() || titleOfUrl(url)
    return start(
      { id, title: named, from: RecordOrigin.url, phase: RecordPhase.reading, reason: null },
      { kind: RecordOrigin.url, url, title: named },
      onDone,
    )
  }

  const read = (id: string, onDone?: Listener): MusicRequest => {
    const entry = folder.find((each) => each.id === id)
    if (!entry) return { refused: `has no record ${id} in the folder` }
    const done = fromFolder.current.get(id)
    const track = done === undefined ? undefined : [...crate, ...own.current].find((each) => each.id === done)
    if (track) {
      onDone?.({ track })
      return { title: track.title }
    }
    if (asked.current.get(id)?.phase === RecordPhase.reading) {
      listen(id, onDone)
      return { title: entry.title }
    }
    return start(
      { id, title: entry.title, from: RecordOrigin.folder, phase: RecordPhase.reading, reason: null },
      { kind: RecordOrigin.folder, entry },
      onDone,
    )
  }

  const shelf = useMemo(() => {
    const byId = new Map(jobs.map((job) => [job.id, job]))
    return folder
      .filter((entry) => !folderRead.has(entry.id))
      .map((entry): ShelfRecord => {
        const job = byId.get(entry.id)
        return {
          id: entry.id,
          title: entry.title,
          phase: job ? job.phase : RecordPhase.unread,
          reason: job?.reason ?? null,
        }
      })
  }, [folder, jobs, folderRead])

  return { tracks, status, add, addUrl, read, shelf, jobs }
}

export { useDjBoothMusic }
export type { DjBoothMusic, MusicFailure, MusicJob, MusicOutcome, MusicRequest, MusicStatus, ShelfRecord }
