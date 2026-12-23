import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"

import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import {
  createBeatReader,
  monoOf,
  VoiceModelPhase,
  type BeatReader,
  type VoiceModelState,
} from "@/components/ui/dj-booth-reader"
import { withVoice } from "@/components/ui/dj-booth-voice"
import type { BoothLibrary } from "@/components/ui/dj-booth-shelf"
import type { VoiceSource } from "@/components/ui/dj-booth-voice-model"
import { useDjBoothFolder } from "@/components/ui/use-dj-booth-folder"
import { useDjBoothMusic, MusicPhase } from "@/components/ui/use-dj-booth-music"

/** Listening for voices: on with the default files, on with files from elsewhere, or off. */
type DjBoothVoice = boolean | VoiceSource

/**
 * Where loading the voice model is, and how many records are read (mapped and, while it listens, heard or past
 * hearing) out of how many, files still being read included.
 */
type BoothVoice = { model: VoiceModelState; maps: { done: number; total: number } }

const noModel: VoiceModelState = { phase: VoiceModelPhase.none }
const defaultSampleRate = 48000

const sourceOf = (voice: DjBoothVoice): VoiceSource | null => (voice === false ? null : voice === true ? {} : voice)

function createHeardStore() {
  let heard: ReadonlySet<string> = new Set()
  const listeners = new Set<() => void>()
  return {
    add: (id: string) => {
      heard = new Set([...heard, id])
      for (const listener of listeners) listener()
    },
    read: () => heard,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

const nothingHeard: ReadonlySet<string> = new Set()

/**
 * Loads the voice model in the reader's worker in the background and listens to each record once it is ready. A
 * record's map gains its voice in place (`track.map`), so the crate, the decks and the agent read it at once; with
 * `voice` off or a model that fails, every bar's voice stays null.
 */
function useDjBoothVoice(
  reader: BeatReader | null,
  records: readonly Track[],
  voice: DjBoothVoice,
  reading = 0,
): BoothVoice {
  const [model, setModel] = useState<VoiceModelState>(noModel)
  const [store] = useState(createHeardStore)
  const heardIds = useSyncExternalStore(store.subscribe, store.read, () => nothingHeard)
  const asked = useRef(new WeakSet<Track>())
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const source = sourceOf(voice)
  const sourceKey = source ? `${source.model ?? ""} ${source.runtime ?? ""}` : null

  const load = useEffectEvent((started: BeatReader) => {
    if (source) started.loadVoice(source, setModel)
  })

  useEffect(() => {
    if (reader && sourceKey !== null) load(reader)
  }, [reader, sourceKey])

  useEffect(() => {
    if (!reader || sourceKey === null || model.phase !== VoiceModelPhase.ready) return
    for (const track of records) {
      const map = track.map
      if (!map || asked.current.has(track)) continue
      asked.current.add(track)
      queue.current = queue.current.then(async () => {
        const heard = await reader.hear(monoOf(track.buffer), track.buffer.sampleRate, map)
        if (heard && track.map === map) track.map = withVoice(map, heard)
        store.add(track.id)
      })
    }
  }, [reader, sourceKey, model.phase, records, store])

  const shown = sourceKey === null ? noModel : model
  const listening = shown.phase === VoiceModelPhase.loading || shown.phase === VoiceModelPhase.ready
  const done = records.filter((track) => track.map && (!listening || heardIds.has(track.id))).length
  return { model: shown, maps: { done, total: records.length + reading } }
}

/**
 * The booth's records and how they're read: one reader, open while the booth is mounted, maps a person's files, the
 * records added by URL and those read from the person's folder (`music` on), then listens to every record for voices
 * in the same worker; `crate` and the music added make `records`.
 */
function useBoothRecords(crate: readonly Track[], engine: DjEngine | null, voice: DjBoothVoice, music = true) {
  const [reader] = useState(createBeatReader)
  useEffect(
    () => () => {
      reader.close()
    },
    [reader],
  )
  const folder = useDjBoothFolder(music)
  const own = useDjBoothMusic(crate, engine?.context.sampleRate ?? defaultSampleRate, reader, folder.files)
  const records = useMemo(() => [...crate, ...own.tracks], [crate, own.tracks])
  const reading = own.status.phase === MusicPhase.reading ? own.status.count : 0
  const library: BoothLibrary | null = music
    ? { addUrl: own.addUrl, read: own.read, shelf: own.shelf, jobs: own.jobs, folder: folder.name }
    : null
  return { music: own, folder, library, records, voice: useDjBoothVoice(reader, records, voice, reading) }
}

export { useBoothRecords, useDjBoothVoice }
export type { BoothVoice, DjBoothVoice }
