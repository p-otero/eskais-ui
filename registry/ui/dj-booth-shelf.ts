import { deckLetter, keyText, onAir, quoted } from "@/components/ui/dj-booth-agent"
import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import { trackUrlOf, RecordPhase } from "@/components/ui/dj-booth-library"
import type { DeckId } from "@/components/ui/dj-booth-view"
import type { DjBoothMusic, MusicJob, MusicOutcome, ShelfRecord } from "@/components/ui/use-dj-booth-music"
import { unavailable } from "@/lib/action-refusal"
import { stringOf } from "@/lib/narrow"

/** What the booth's agent actions add and read records with: the booth's own music, and the folder's name. */
type BoothLibrary = Pick<DjBoothMusic, "addUrl" | "read" | "shelf" | "jobs"> & { folder: string | null }

/**
 * The records an agent can't see in the crate yet: the person's folder (its name, how many of its records aren't read
 * and the first few by path; `findRecords` searches the rest) and what is being read or just failed, with why.
 */
type LibraryStatus = {
  folder: string | null
  unread: number
  unreadTitles: string[]
  reading: Pick<MusicJob, "title" | "from" | "phase" | "reason">[]
}

/** A record `findRecords` found: read (with its tempo and key) or not yet. */
type FoundRecord = { title: string; read: boolean; bpm: number | null; key: string | null; state: string }

const shownUnread = 12
const shownMatches = 20
const listedTitles = 12
const longestTitle = 120

function libraryStatus(library: BoothLibrary | null | undefined): LibraryStatus {
  if (!library) return { folder: null, unread: 0, unreadTitles: [], reading: [] }
  const unread = library.shelf.filter((record) => record.phase === RecordPhase.unread)
  return {
    folder: library.folder,
    unread: unread.length,
    unreadTitles: unread.slice(0, shownUnread).map((record) => record.title),
    reading: library.jobs.map(({ title, from, phase, reason }) => ({ title, from, phase, reason })),
  }
}

/** Whether a record matches a search: every word in its title, or the query as a tempo or a Camelot key. */
function matchesRecord(title: string, query: string, track?: Track) {
  const words = query.trim().toLowerCase()
  if (words === "") return true
  const lower = title.toLowerCase()
  if (words.split(/\s+/).every((word) => lower.includes(word))) return true
  if (!track) return false
  const key = track.map?.key
  return (
    String(Math.round(track.bpm)).startsWith(words) ||
    key?.camelot.toLowerCase() === words ||
    key?.name.toLowerCase().includes(words) === true
  )
}

/** Up to 20 records, read or not, that match `query`, and how many more do. */
function findRecords(query: string, crate: readonly Track[], shelf: readonly ShelfRecord[]) {
  const read = crate
    .filter((track) => matchesRecord(track.title, query, track))
    .map((track): FoundRecord => ({
      title: track.title,
      read: true,
      bpm: Math.round(track.bpm * 100) / 100,
      key: keyText(track.map),
      state: "in the crate",
    }))
  const unread = shelf
    .filter((record) => matchesRecord(record.title, query))
    .map((record): FoundRecord => ({
      title: record.title,
      read: false,
      bpm: null,
      key: null,
      state:
        record.phase === RecordPhase.reading
          ? "reading"
          : record.phase === RecordPhase.failed
            ? `couldn't be read: it ${record.reason ?? "failed"}`
            : "not read yet",
    }))
  const all = [...read, ...unread]
  return { matches: all.slice(0, shownMatches), more: Math.max(0, all.length - shownMatches) }
}

/** The folder record an agent names, by title or id, that isn't read yet. */
function shelfRecordOf(library: BoothLibrary, record: unknown) {
  const name = stringOf(record).trim().toLowerCase()
  return library.shelf.find((each) => each.id === record || each.title.toLowerCase() === name) ?? null
}

/** How a read ended, in a sentence for the subtitles and the agent. */
function outcomeText(outcome: MusicOutcome) {
  if (!("track" in outcome)) return `${outcome.title} couldn't be added: it ${outcome.reason}.`
  const { track } = outcome
  const key = keyText(track.map)
  return `${track.title} joins the crate: ${String(Math.round(track.bpm))} BPM${key ? `, ${key}` : ""}.`
}

type ShelfOptions = { disabled?: boolean; crate?: readonly Track[]; library?: BoothLibrary | null }

type Loading = { engine: DjEngine; crate: readonly Track[]; did: (text: string, controls: readonly never[]) => string }

/**
 * The booth's actions for records it doesn't hold yet: `addTrack` by URL, `read` and `findRecords` over the person's
 * folder, and `load`'s way with a folder record. Each read is announced with `announce` when it ends, as the agent's
 * step has ended by then.
 */
function createShelfActions({ options, announce }: { options: () => ShelfOptions; announce: (text: string) => void }) {
  const libraryFor = (action: string) => {
    const { disabled, library } = options()
    if (disabled) return unavailable(action, "isn't available while the booth is disabled")
    if (!library) return unavailable(action, "isn't available: this booth doesn't take music")
    return library
  }
  const loadFromFolder = (deck: DeckId, record: unknown, ready: Loading) => {
    const { library } = options()
    const unread = library ? shelfRecordOf(library, record) : null
    const letter = deckLetter(deck)
    if (!library || !unread) {
      const titles = ready.crate.slice(0, listedTitles).map((each) => `"${each.title}"`)
      const more = ready.crate.length + (library?.shelf.length ?? 0) - titles.length
      const rest = more > 0 ? ` and ${String(more)} more that findRecords searches` : ""
      return unavailable("load", `takes a record in the crate (${titles.join(", ")}${rest}), not ${quoted(record)}`)
    }
    const asked = library.read(unread.id, (outcome) => {
      if (!("track" in outcome)) {
        announce(outcomeText(outcome))
        return
      }
      const { track } = outcome
      if (onAir(ready.engine, deck)) {
        announce(`${track.title} is read, but deck ${letter} is on air, so it waits in the crate.`)
        return
      }
      ready.engine.load(deck, track)
      announce(`${track.title} (${String(Math.round(track.bpm))} BPM) is read and on deck ${letter}.`)
    })
    if ("refused" in asked) return unavailable("load", asked.refused)
    return ready.did(`Reading ${asked.title} from the folder: it goes on deck ${letter} once it's read.`, [])
  }
  return {
    /** `load` for a record the crate doesn't hold: a folder record is read, then loaded if its deck is still free. */
    loadFromFolder,
    /**
     * Fetches an audio file from `url` (one the page can read: its server allows it with CORS), reads its tempo, key
     * and map on this device and adds it to the crate as `title`, or as the file's name. Returns at once while it
     * reads; the record joins the crate's snapshot when it's in, or `library.reading` says why it couldn't.
     */
    addTrack(url: unknown, title?: unknown) {
      const library = libraryFor("addTrack")
      const parsed = trackUrlOf(url)
      if (typeof parsed === "string") return unavailable("addTrack", parsed)
      const named = title === undefined || title === null ? undefined : typeof title === "string" ? title.trim() : null
      if (named === null || (named !== undefined && named.length > longestTitle)) {
        return unavailable(
          "addTrack",
          `takes a title of up to ${String(longestTitle)} characters, not ${quoted(title)}`,
        )
      }
      const asked = library.addUrl(parsed, named || undefined, (outcome) => {
        announce(outcomeText(outcome))
      })
      if ("refused" in asked) return unavailable("addTrack", asked.refused)
      announce(`Reading ${asked.title} from ${parsed.hostname}.`)
      return `Reading "${asked.title}" from ${parsed.hostname}: it joins the crate with its tempo and key in a few seconds. Read the booth again to see it, or library.reading for why it couldn't.`
    },
    /** Reads a record from the person's folder ahead of loading it, so its tempo, key and map are known. */
    read(record: unknown) {
      const library = libraryFor("read")
      const unread = shelfRecordOf(library, record)
      if (!unread) {
        const name = stringOf(record).trim().toLowerCase()
        if ((options().crate ?? []).some((each) => each.title.toLowerCase() === name)) {
          return `${stringOf(record)} is already read.`
        }
        return unavailable("read", `takes a record from the folder that isn't read yet, not ${quoted(record)}`)
      }
      const asked = library.read(unread.id, (outcome) => {
        announce(outcomeText(outcome))
      })
      if ("refused" in asked) return unavailable("read", asked.refused)
      return `Reading ${asked.title}: its tempo, key and map join the crate in a few seconds.`
    },
    /**
     * Searches every record at hand, read or not, by words of its title, a tempo ("124") or a key ("8A"): up to 20
     * matches, each read or not yet, and how many more there are.
     */
    findRecords(query: unknown) {
      const words = typeof query === "string" ? query.trim() : ""
      if (words === "") {
        return unavailable("findRecords", `takes words of a title, a tempo or a key, not ${quoted(query)}`)
      }
      const { crate = [], library } = options()
      return findRecords(words, crate, library?.shelf ?? [])
    },
  }
}

export { createShelfActions, findRecords, libraryStatus, matchesRecord, outcomeText, shelfRecordOf }
export type { BoothLibrary, FoundRecord, LibraryStatus }
