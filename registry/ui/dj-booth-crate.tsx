import { useState, type ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import { matchesRecord } from "@/components/ui/dj-booth-shelf"
import type { BoothLegends } from "@/components/ui/dj-booth-stage"
import { deckIds, type DeckId } from "@/components/ui/dj-booth-view"
import { voiceRuns } from "@/components/ui/dj-booth-voice"
import { SearchField } from "@/components/ui/search-field"
import { SidePanel } from "@/components/ui/side-panel"
import { useBoothValue, type ValuesStore } from "@/components/ui/use-dj-booth"
import type { DjBoothMusic, ShelfRecord } from "@/components/ui/use-dj-booth-music"
import { RecordPhase } from "@/components/ui/dj-booth-library"
import { GridFit } from "@/components/ui/dj-booth-map"

/** The crate panel's words: its title, its search, each record's facts and its load buttons. */
type DjBoothCrateLabels = {
  crate: string
  searchCrate: string
  /** The search field's placeholder. */
  searchHint: string
  /** When no record matches the search. */
  noMatch: string
  /** A record's tempo, with `≈` before it where the grid is loose. */
  tempo: (bpm: number, loose: boolean) => string
  looseTempo: string
  /** Where the record has a voice, as bar ranges: "Voice 33–48, 65–80". */
  voice: (ranges: string) => string
  /** The record is on a deck, by its letter. */
  onDeck: (letter: string) => string
  /** The button that loads a record on a deck, by the record's title and the deck's letter. */
  loadOn: (title: string, letter: string) => string
  /** A record from the person's folder that isn't read yet: it's read when it's loaded. */
  notReadYet: string
  readingRecord: string
  readFailed: string
  /** Under the list when more of the folder's records than it shows match: search to find them. */
  moreRecords: (count: number) => string
  closeCrate: string
}

const djBoothCrateLabels: DjBoothCrateLabels = {
  crate: "Crate",
  searchCrate: "Search the crate",
  searchHint: "Title, tempo or key",
  noMatch: "No record matches.",
  tempo: (bpm, loose) => `${loose ? "≈" : ""}${String(Math.round(bpm))} BPM`,
  looseTempo: "Loose tempo",
  voice: (ranges) => `Voice ${ranges}`,
  onDeck: (letter) => `On ${letter}`,
  loadOn: (title, letter) => `Load ${title} on ${letter}`,
  notReadYet: "Not read yet",
  readingRecord: "Reading…",
  readFailed: "Couldn't read",
  moreRecords: (count) => `${String(count)} more in the folder: search to find them.`,
  closeCrate: "Close the crate",
}

const shownRuns = 3

function voiceRangesOf(track: Track) {
  const runs = track.map ? voiceRuns(track.map) : []
  if (runs.length === 0) return null
  const shown = runs.slice(0, shownRuns).map((run) => `${String(run.from)}–${String(run.to)}`)
  return `${shown.join(", ")}${runs.length > shownRuns ? "…" : ""}`
}

const shownShelf = 100

type CrateProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  crate: readonly Track[]
  /** The person's folder's records not read yet, listed after the crate's. */
  shelf: readonly ShelfRecord[]
  /** Reads a folder record, which a press then loads on a deck that is still free. */
  read: DjBoothMusic["read"]
  decks: Record<DeckId, Track | null>
  engine: DjEngine | null
  values: ValuesStore
  legends: BoothLegends
  labels: DjBoothCrateLabels
  disabled: boolean
  /** Where focus goes when the panel closes with focus in it. */
  returnFocus: () => HTMLElement | null
  /** The drop area for a person's own music, at the foot of the list. */
  music?: ReactNode
}

/**
 * The records at hand, in a panel over the stage: what each one's map knows (tempo, key, a loose grid, where a voice
 * is), a search by title, tempo or key, and an A and a B button to load it on that deck, for a person. Agents load
 * with `load`.
 */
function DjBoothCrate({
  open,
  onOpenChange,
  crate,
  shelf,
  read,
  decks,
  engine,
  values,
  legends,
  labels,
  disabled,
  returnFocus,
  music,
}: CrateProps) {
  const [query, setQuery] = useState("")
  const shown = crate.filter((track) => matchesRecord(track.title, query, track))
  const unread = shelf.filter((record) => matchesRecord(record.title, query))
  const unreadShown = unread.slice(0, shownShelf)
  const onAir = {
    a: useBoothValue(values, "a.motor") > 0.5,
    b: useBoothValue(values, "b.motor") > 0.5,
  }
  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      title={labels.crate}
      narrow="overlay"
      scope="dj-booth-crate"
      returnFocus={returnFocus}
      labels={{ close: labels.closeCrate }}
      className="pointer-events-auto absolute inset-y-0 end-0 z-sticky w-(--dj-booth-crate-width,22rem) max-w-full rounded-floating border border-floating-border bg-floating shadow-floating backdrop-floating in-data-[layout=narrow]:inset-0 in-data-[layout=narrow]:w-full in-data-[layout=narrow]:rounded-none"
    >
      <div data-slot="dj-booth-crate" data-agent-hidden="" className="flex flex-col gap-group">
        <SearchField
          label={labels.searchCrate}
          placeholder={labels.searchHint}
          value={query}
          onValueChange={(next) => {
            setQuery(next)
          }}
        />
        {shown.length + unread.length > 0 ? (
          <ul className="-mx-inline flex flex-col">
            {shown.map((track) => {
              const loose = track.map?.grid === GridFit.loose
              const on = deckIds.find((deck) => decks[deck]?.id === track.id) ?? null
              const voice = voiceRangesOf(track)
              return (
                <li
                  key={track.id}
                  data-slot="dj-booth-crate-record"
                  className="flex items-center gap-items border-t border-border px-inline py-inset-item first:border-t-0"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-inline">
                    <span className="truncate text-body font-medium">{track.title}</span>
                    <span className="flex flex-wrap gap-inline">
                      <Badge variant="secondary" className="font-mono">
                        {labels.tempo(track.bpm, loose)}
                      </Badge>
                      {track.map?.key ? (
                        <Badge tone="violet" className="font-mono">
                          {track.map.key.camelot}
                        </Badge>
                      ) : null}
                      {loose ? <Badge tone="warning">{labels.looseTempo}</Badge> : null}
                      {voice ? (
                        <Badge variant="outline" className="font-mono">
                          {labels.voice(voice)}
                        </Badge>
                      ) : null}
                      {on ? <Badge variant="outline">{labels.onDeck(legends.decks[on])}</Badge> : null}
                    </span>
                  </div>
                  <span className="flex shrink-0 gap-inline">
                    {deckIds.map((deck) => {
                      const busy = on === deck
                      return (
                        <Button
                          key={deck}
                          size="icon"
                          variant="outline"
                          data-deck={deck}
                          data-busy={busy ? "" : undefined}
                          aria-label={labels.loadOn(track.title, legends.decks[deck])}
                          disabled={disabled || !engine || busy || onAir[deck]}
                          className="size-control-sm font-mono text-caption font-bold data-[deck=a]:text-destructive-soft-foreground data-[deck=b]:text-info-soft-foreground data-busy:bg-secondary data-busy:text-muted-foreground"
                          onClick={() => {
                            engine?.load(deck, track)
                          }}
                        >
                          {legends.decks[deck]}
                        </Button>
                      )
                    })}
                  </span>
                </li>
              )
            })}
            {unreadShown.map((record) => (
              <li
                key={record.id}
                data-slot="dj-booth-crate-record"
                data-read="false"
                className="flex items-center gap-items border-t border-border px-inline py-inset-item first:border-t-0"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-inline">
                  <span className="truncate text-body font-medium text-muted-foreground">{record.title}</span>
                  <span className="flex flex-wrap gap-inline">
                    {record.phase === RecordPhase.failed ? (
                      <Badge tone="warning" title={record.reason ?? undefined}>
                        {labels.readFailed}
                      </Badge>
                    ) : (
                      <Badge variant="outline">
                        {record.phase === RecordPhase.reading ? labels.readingRecord : labels.notReadYet}
                      </Badge>
                    )}
                  </span>
                </div>
                <span className="flex shrink-0 gap-inline">
                  {deckIds.map((deck) => (
                    <Button
                      key={deck}
                      size="icon"
                      variant="outline"
                      data-deck={deck}
                      aria-label={labels.loadOn(record.title, legends.decks[deck])}
                      disabled={disabled || !engine || record.phase === RecordPhase.reading || onAir[deck]}
                      className="size-control-sm font-mono text-caption font-bold data-[deck=a]:text-destructive-soft-foreground data-[deck=b]:text-info-soft-foreground"
                      onClick={() => {
                        read(record.id, (outcome) => {
                          if ("track" in outcome && engine && engine.read(`${deck}.motor`) < 0.5) {
                            engine.load(deck, outcome.track)
                          }
                        })
                      }}
                    >
                      {legends.decks[deck]}
                    </Button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-muted-foreground">{labels.noMatch}</p>
        )}
        {unread.length > unreadShown.length ? (
          <p className="text-body-sm text-muted-foreground">{labels.moreRecords(unread.length - unreadShown.length)}</p>
        ) : null}
        {music}
      </div>
    </SidePanel>
  )
}

export { DjBoothCrate, djBoothCrateLabels }
export type { DjBoothCrateLabels }
