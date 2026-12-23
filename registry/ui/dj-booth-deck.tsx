import { ChevronDownIcon, PauseIcon, PlayIcon } from "lucide-react"
import { memo, type Ref } from "react"

import { Button } from "@/components/ui/button"
import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import { boothGlassClassName } from "@/components/ui/dj-booth-floating"
import { togglePlay } from "@/components/ui/dj-booth-hands"
import type { SectionKind, TrackMap } from "@/components/ui/dj-booth-map"
import type { DeckId } from "@/components/ui/dj-booth-view"
import { Toggle } from "@/components/ui/toggle"
import { useBoothValue, type ValuesStore } from "@/components/ui/use-dj-booth"
import { useOverview } from "@/components/ui/use-dj-booth-waves"
import { cn } from "@/lib/utils"

/** The words on a deck card: its play button, an empty deck, a record still being read, and the sections' names. */
type DjBoothDeckLabels = {
  /** Names a deck's card by its letter: "Deck A". */
  deckCard: (letter: string) => string
  play: string
  /** The record button's text on an empty deck; it opens the crate. */
  chooseRecord: string
  /** Names the record button, after the deck's letter: "A Record: Loop 01". */
  recordOf: (letter: string, title: string | null) => string
  /** Where an empty deck's waveform goes. */
  emptyDeck: string
  /** While a record's map is read. */
  readingRecord: string
  /** A record's tempo now, with its key where its map found one. */
  tempoNow: (bpm: number) => string
  sections: Record<SectionKind, string>
}

const djBoothDeckLabels: DjBoothDeckLabels = {
  deckCard: (letter) => `Deck ${letter}`,
  play: "Play",
  chooseRecord: "Choose a record",
  recordOf: (letter, title) => `${letter} record: ${title ?? "none"}`,
  emptyDeck: "No record. Choose one from the crate, or drop a file on the booth.",
  readingRecord: "Reading the record…",
  tempoNow: (bpm) => `${bpm.toFixed(1)} BPM`,
  sections: { intro: "Intro", groove: "Groove", build: "Build", drop: "Drop", break: "Break", outro: "Outro" },
}

type DeckCardProps = {
  deck: DeckId
  letter: string
  engine: DjEngine | null
  values: ValuesStore
  track: Track | null
  pitchRange: number
  labels: DjBoothDeckLabels
  disabled: boolean
  waves: boolean
  /** Bars of this record where the plan sets a move. */
  planBars: readonly number[]
  playhead: Ref<HTMLDivElement>
  onChooseRecord: (deck: DeckId, from: HTMLElement) => void
}

function Overview({
  track,
  planBars,
  sections,
  playhead,
  emptyText,
  readingText,
}: {
  track: Track | null
  planBars: readonly number[]
  sections: Record<SectionKind, string>
  playhead: Ref<HTMLDivElement>
  emptyText: string
  readingText: string
}) {
  if (!track) {
    return (
      <p
        data-slot="dj-booth-overview"
        data-state="empty"
        className="flex h-(--dj-booth-overview-height) items-center justify-center rounded-control border border-dashed border-input-strong px-inset-item text-center text-caption text-muted-foreground"
      >
        {emptyText}
      </p>
    )
  }
  if (!track.map) {
    return (
      <div
        data-slot="dj-booth-overview"
        data-state="reading"
        className="flex h-(--dj-booth-overview-height) animate-pulse items-center justify-center rounded-control bg-skeleton text-caption text-muted-foreground"
      >
        {readingText}
      </div>
    )
  }
  return <MappedOverview map={track.map} planBars={planBars} sections={sections} playhead={playhead} />
}

function MappedOverview({
  map,
  planBars,
  sections,
  playhead,
}: {
  map: TrackMap
  planBars: readonly number[]
  sections: Record<SectionKind, string>
  playhead: Ref<HTMLDivElement>
}) {
  const canvas = useOverview(map, planBars, sections)
  return (
    <div
      data-slot="dj-booth-overview"
      data-state="mapped"
      aria-hidden="true"
      dir="ltr"
      className="relative h-(--dj-booth-overview-height) overflow-hidden"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full" />
      <div ref={playhead} className="pointer-events-none absolute inset-0 will-change-transform">
        <div className="absolute inset-y-0 end-full w-full bg-background/45" />
        <div className="absolute inset-y-0 start-0 w-0.5 -translate-x-1/2 bg-foreground shadow-control" />
      </div>
    </div>
  )
}

/**
 * A deck's card under the stage: its letter, the record (a press opens the crate), its tempo and key, play, and the
 * overview of the whole record with the playhead moving along it.
 */
const DjBoothDeckCard = memo(function DjBoothDeckCard({
  deck,
  letter,
  engine,
  values,
  track,
  pitchRange,
  labels,
  disabled,
  waves,
  planBars,
  playhead,
  onChooseRecord,
}: DeckCardProps) {
  const playing = useBoothValue(values, `${deck}.motor`) > 0.5
  const pitch = useBoothValue(values, `${deck}.pitch`)
  const key = track?.map?.key?.camelot
  return (
    <section
      data-slot="dj-booth-deck"
      data-deck={deck}
      aria-label={labels.deckCard(letter)}
      className={cn(
        "@container flex min-w-0 flex-col gap-items rounded-floating px-inset-item py-inset-item",
        boothGlassClassName,
      )}
    >
      <div
        className="flex min-w-0 items-center gap-items in-data-[layout=wide]:data-[deck=b]:flex-row-reverse"
        data-deck={deck}
      >
        <span
          aria-hidden="true"
          data-deck={deck}
          className="grid size-6 shrink-0 place-items-center rounded-control font-mono text-caption font-bold data-[deck=a]:bg-destructive-soft data-[deck=a]:text-destructive-soft-foreground data-[deck=b]:bg-info-soft data-[deck=b]:text-info-soft-foreground"
        >
          {letter}
        </span>
        <Button
          variant="secondary"
          size="sm"
          aria-label={labels.recordOf(letter, track?.title ?? null)}
          disabled={disabled}
          className="min-w-0 shrink rounded-full"
          onClick={(event) => {
            onChooseRecord(deck, event.currentTarget)
          }}
        >
          <span className="truncate">{track?.title ?? labels.chooseRecord}</span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>
        {track ? (
          <span className="flex shrink-0 gap-items font-mono text-caption text-muted-foreground">
            <span className="text-foreground tabular-nums">
              {labels.tempoNow(track.bpm * (1 + pitch * pitchRange))}
            </span>
            {key ? <span className="@max-xs:hidden">{key}</span> : null}
          </span>
        ) : null}
        <span className="flex-1" />
        <Toggle
          size="icon"
          variant="outline"
          aria-label={`${letter} ${labels.play}`}
          disabled={disabled || !engine || !track}
          pressed={playing}
          className="shrink-0 rounded-full"
          onPressedChange={() => {
            if (engine) togglePlay(engine, deck)
          }}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </Toggle>
      </div>
      {waves ? (
        <Overview
          track={track}
          planBars={planBars}
          sections={labels.sections}
          playhead={playhead}
          emptyText={labels.emptyDeck}
          readingText={labels.readingRecord}
        />
      ) : null}
    </section>
  )
})

function LaneLabel({ letter, deck, track, values, pitchRange, labels }: LaneProps) {
  const pitch = useBoothValue(values, `${deck}.pitch`)
  return (
    <span className="w-fit rounded-control bg-background/70 px-inset-chip font-mono text-caption font-semibold text-foreground">
      {track ? `${letter} · ${labels.tempoNow(track.bpm * (1 + pitch * pitchRange))}` : letter}
    </span>
  )
}

type LaneProps = {
  letter: string
  deck: DeckId
  track: Track | null
  values: ValuesStore
  pitchRange: number
  labels: DjBoothDeckLabels
}

/**
 * Both records a few beats either side of now, stacked, each on its own beat grid, with a line where now is: their
 * kicks land together when their grid lines do. Drawn by `useWaves`, every frame while it shows.
 */
function DjBoothZoom({
  canvas,
  decks,
  letters,
  values,
  pitchRange,
  labels,
}: {
  canvas: Ref<HTMLCanvasElement>
  decks: Record<DeckId, Track | null>
  letters: Record<DeckId, string>
  values: ValuesStore
  pitchRange: number
  labels: DjBoothDeckLabels
}) {
  const shared = { values, pitchRange, labels }
  return (
    <div
      data-slot="dj-booth-zoom"
      aria-hidden="true"
      className={cn("relative h-(--dj-booth-zoom-height) overflow-hidden rounded-floating", boothGlassClassName)}
    >
      <canvas ref={canvas} dir="ltr" className="absolute inset-0 size-full" />
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between px-inset-item py-inline">
        <LaneLabel letter={letters.a} deck="a" track={decks.a} {...shared} />
        <LaneLabel letter={letters.b} deck="b" track={decks.b} {...shared} />
      </div>
    </div>
  )
}

export { DjBoothDeckCard, djBoothDeckLabels, DjBoothZoom }
export type { DjBoothDeckLabels }
