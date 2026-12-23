import { FileInput, FileInputDropzone } from "@ui-sdk/react/file-input"
import { createParts } from "@ui-sdk/react/primitive"
import { PowerIcon } from "lucide-react"
import { useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { DjBoothConsole, type DjBoothConsoleLabels } from "@/components/ui/dj-booth-console"
import { DjBoothCrate, djBoothCrateLabels } from "@/components/ui/dj-booth-crate"
import { DjBoothDeckCard, djBoothDeckLabels, DjBoothZoom } from "@/components/ui/dj-booth-deck"
import { Motor, type Track } from "@/components/ui/dj-booth-engine"
import { DjBoothBar, djBoothChromeLabels } from "@/components/ui/dj-booth-floating"
import { createHands } from "@/components/ui/dj-booth-hands"
import { createKeys } from "@/components/ui/dj-booth-keys"
import { DjBoothLoading, djBoothLoadingLabels } from "@/components/ui/dj-booth-loading"
import { DjBoothMusic, djBoothMusicLabels } from "@/components/ui/dj-booth-music"
import { DjBoothPlan, DjBoothSubtitles, keepScheduled, mergePlans, planBarsOf } from "@/components/ui/dj-booth-overlay"
import { DjBoothPhoneOutput, djBoothPhoneLabels } from "@/components/ui/dj-booth-phones"
import {
  createDjBoothController,
  djBooth,
  type BoothAction,
  type DjBoothController,
  type PlanItem,
} from "@/components/ui/dj-booth-primitive"
import type { BoothLegends, BoothWallPaint } from "@/components/ui/dj-booth-stage"
import { audioTypes } from "@/components/ui/dj-booth-reader"
import { DjBoothShortcuts, djBoothShortcutLabels } from "@/components/ui/dj-booth-shortcuts"
import { deckIds, type DeckId } from "@/components/ui/dj-booth-view"
import { useDjBooth, type DjBoothCamera } from "@/components/ui/use-dj-booth"
import { useFullscreen, useNarrowBooth, useRecent, useRecorder } from "@/components/ui/use-dj-booth-chrome"
import { useDjBoothPhones } from "@/components/ui/use-dj-booth-phones"
import { useBoothRecords, type DjBoothVoice } from "@/components/ui/use-dj-booth-voice"
import { useDjBoothStage, BoothRenderer } from "@/components/ui/use-dj-booth-stage"
import { useWaves, useWavesShown } from "@/components/ui/use-dj-booth-waves"
import { useMediaQuery } from "@/components/ui/use-media-query"
import { cn, type StateClassName } from "@/lib/utils"
import { BoothRoom } from "@/components/ui/dj-booth-room-wall"

const { Root: DjBoothRoot } = createParts(djBooth, { root: "div" })

/** The words printed on the mixer's faceplate. */
const djBoothLegends: BoothLegends = {
  trim: "Trim",
  hi: "Hi",
  mid: "Mid",
  low: "Low",
  filter: "Filter",
  kill: "Kill",
  cue: "Cue",
  master: "Master",
  cueMix: "Cue mix",
  phones: "Phones",
  crossfader: "Crossfader",
  decks: { a: "A", b: "B" },
}

/**
 * Every word the booth shows or says to a screen reader: the power button, the bar over the stage, the deck cards,
 * the crate, the phones and a person's controls, each said after a deck's letter.
 */
const djBoothLabels = {
  ...djBoothMusicLabels,
  ...djBoothShortcutLabels,
  ...djBoothPhoneLabels,
  ...djBoothChromeLabels,
  ...djBoothCrateLabels,
  ...djBoothDeckLabels,
  ...djBoothLoadingLabels,
  power: "Turn the sound on",
  plan: "Plan",
  fader: "Fader",
  pitch: "Pitch",
  pushAhead: "Push ahead",
  holdBack: "Hold back",
} satisfies DjBoothConsoleLabels & { power: string; plan: string }

type DjBoothLabels = typeof djBoothLabels

type DjBoothState = { renderer: BoothRenderer; powered: boolean }

type DjBoothProps = Omit<ComponentProps<"div">, "className" | "children" | "title"> & {
  /** The records at hand, which `load` takes by title. */
  crate: readonly Track[]
  /** Where the camera looks, to control it; the bar over the stage changes it through `onCameraChange`. */
  camera?: DjBoothCamera
  defaultCamera?: DjBoothCamera
  onCameraChange?: (camera: DjBoothCamera) => void
  /** The booth's name in the pill over the stage; `labels.title` by default. */
  title?: ReactNode
  /** Who the pill says is mixing while moves come in; `labels.agent` by default. */
  mixer?: string
  /** The app's own buttons at the end of the bar over the stage, like one that connects an agent. */
  actions?: ReactNode
  /** The set behind the booth: `none`, the dark studio (the default), or `tiles`, a room of white tiles. */
  room?: BoothRoom
  /** Paints the app's marks on the room's back wall, worn and lit with the tiles; a new function paints it again. */
  roomMarks?: BoothWallPaint
  legends?: BoothLegends
  labels?: Partial<DjBoothLabels>
  /** The pitch faders' range, 0.08 for ±8 %. */
  pitchRange?: number
  motor?: Motor
  disabled?: boolean
  controller?: DjBoothController
  /** Every move made on the booth, by an agent or the app, with a sentence that says what it does. */
  onAction?: (action: BoothAction) => void
  /** Offers to add music to the crate: files or a folder from the person's device, and `addTrack` by URL; on by default. */
  music?: boolean
  /** Offers a choice of where the phones play: a split cable, or another output such as a USB sound card; on by default. */
  phones?: boolean
  /** Offers the keyboard shortcuts (play, cue, faders, pitch, pushes and the crossfader) and lists them; on by default. */
  shortcuts?: boolean
  /** Shows what the agent says and does as subtitles over the stage, and its plan; on by default. */
  subtitles?: boolean
  /** Offers to record the set to an audio file on this device, for a person and through `startRecording`; on by default. */
  recording?: boolean
  /** Listens for voices in every record after its map; on by default, `{ model, runtime }` serves its files, or `false`. */
  voice?: DjBoothVoice
  className?: StateClassName<DjBoothState>
  children?: ReactNode
}

const subtitleLines = 2
const liveForMs = 45_000
const zoomBeats = { wide: 6, narrow: 3 } as const

const noFiles: File[] = []

/**
 * Two turntables and a two-channel mixer an agent plays like a DJ, every move timed in bars. The 3D booth fills the
 * component's box, with the controls floating over it; a person turns the sound on, as browsers keep audio silent
 * until a press.
 */
function DjBooth({
  crate,
  camera: controlledCamera,
  defaultCamera = "follow",
  onCameraChange,
  title,
  mixer,
  actions,
  room = BoothRoom.none,
  roomMarks,
  legends = djBoothLegends,
  labels: labelOverrides,
  pitchRange = 0.08,
  motor = Motor.fast,
  disabled = false,
  controller: outside,
  onAction,
  subtitles = true,
  music: offerMusic = true,
  shortcuts = true,
  phones: offerPhones = true,
  recording: offerRecording = true,
  voice: listen = true,
  onKeyDown,
  className,
  children,
  ...props
}: DjBoothProps) {
  const [lines, setLines] = useState<readonly string[]>([])
  const [plan, setPlan] = useState<readonly PlanItem[]>([])
  const [scheduled, setScheduled] = useState<readonly PlanItem[]>([])
  const [ownCamera, setOwnCamera] = useState<DjBoothCamera>(defaultCamera)
  const [crateOpen, setCrateOpen] = useState(false)
  const [activity, setActivity] = useState(0)
  const camera = controlledCamera ?? ownCamera
  const shownPlan = useMemo(() => mergePlans(plan, scheduled), [plan, scheduled])
  const labels = { ...djBoothLabels, ...labelOverrides }
  const root = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const crateReturn = useRef<HTMLElement | null>(null)
  const own = useMemo(() => createDjBoothController(), [])
  const controller = outside ?? own
  const [renderer, setRenderer] = useState<BoothRenderer>(BoothRenderer.pending)
  const [decks, setDecks] = useState<Record<DeckId, Track | null>>({ a: null, b: null })
  const { show, seen } = useDjBoothStage(host, { legends, decks, room, roomMarks, onRenderer: setRenderer })
  const booth = useDjBooth({ show, camera, controller, pitchRange, motor, onDecks: setDecks })
  const state = { renderer, powered: booth.powered }
  const { engine, person } = booth
  const { music, folder, library, records, voice } = useBoothRecords(crate, engine, listen, offerMusic)
  const phones = useDjBoothPhones(engine)
  const narrow = useNarrowBooth(root)
  const coarse = useMediaQuery("(pointer: coarse)")
  const fullscreen = useFullscreen(root)
  const { recorder, state: recorderState, supported: canRecord } = useRecorder()
  const [waves, setWaves] = useWavesShown()
  const wave = useWaves({ engine, running: waves && booth.powered, beats: narrow ? zoomBeats.narrow : zoomBeats.wide })
  const live = useRecent(activity, liveForMs)
  const planBars = useMemo(() => planBarsOf(shownPlan), [shownPlan])
  const hands = useMemo(
    () =>
      createHands({
        engine: () => engine,
        disabled: () => disabled,
        shot: (aspect) => seen(person.shot(aspect)),
        hold: person.hold,
        aim: person.aim,
      }),
    [engine, disabled, person, seen],
  )
  const keys = useMemo(
    () => createKeys({ engine: () => engine, disabled: () => disabled || !shortcuts, aim: person.aim }),
    [engine, disabled, shortcuts, person],
  )
  const letters = legends.decks

  const chooseRecord = (_deck: DeckId, from: HTMLElement) => {
    crateReturn.current = from
    setCrateOpen(true)
  }

  const dock = (
    <div data-slot="dj-booth-dock" className="pointer-events-auto flex flex-col gap-items">
      <div className={cn((!waves || !(decks.a?.wave ?? decks.b?.wave)) && "hidden")}>
        <DjBoothZoom
          canvas={wave.zoom}
          decks={decks}
          letters={letters}
          values={booth.values}
          pitchRange={pitchRange}
          labels={labels}
        />
      </div>
      <div data-slot="dj-booth-decks" className="grid grid-cols-2 gap-items in-data-[layout=narrow]:grid-cols-1">
        {deckIds.map((deck) => (
          <DjBoothDeckCard
            key={deck}
            deck={deck}
            letter={letters[deck]}
            engine={engine}
            values={booth.values}
            track={decks[deck]}
            pitchRange={pitchRange}
            labels={labels}
            disabled={disabled}
            waves={waves}
            planBars={planBars[deck]}
            playhead={wave.playhead[deck]}
            onChooseRecord={chooseRecord}
          />
        ))}
      </div>
    </div>
  )

  const crateParts = (
    <DjBoothCrate
      open={crateOpen}
      onOpenChange={setCrateOpen}
      crate={records}
      shelf={music.shelf}
      read={music.read}
      decks={decks}
      engine={engine}
      values={booth.values}
      legends={legends}
      labels={labels}
      disabled={disabled}
      returnFocus={() => crateReturn.current}
      music={offerMusic ? <DjBoothMusic status={music.status} folder={folder} labels={labels} /> : null}
    />
  )

  return (
    <DjBoothRoot
      ref={root}
      controller={controller}
      engine={booth.engine}
      crate={records}
      pitchRange={pitchRange}
      disabled={disabled}
      recorder={offerRecording ? recorder : null}
      library={library}
      data-layout={narrow ? "narrow" : "wide"}
      onAction={(action: BoothAction) => {
        booth.touch(action)
        const { scheduled: moves = [] } = action
        if (moves.length > 0) setScheduled((current) => keepScheduled([...current, ...moves], action.from))
        setLines((said) => [...said, action.text].slice(-subtitleLines))
        setActivity((count) => count + 1)
        onAction?.(action)
      }}
      onPlan={setPlan}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event)
        if (!event.defaultPrevented) keys.onKeyDown(event)
      }}
      className={cn(
        "dark relative isolate flex w-full flex-col overflow-hidden rounded-(--dj-booth-radius,var(--surface-radius)) text-foreground",
        typeof className === "function" ? className(state) : className,
      )}
      {...props}
    >
      <FileInput
        multiple
        accept={audioTypes}
        value={noFiles}
        onValueChange={(files) => {
          music.add(files)
        }}
        announcement={() => null}
        disabled={disabled || !offerMusic}
        className="contents"
      >
        <FileInputDropzone
          className="relative min-h-0 flex-1"
          render={(part) => <div {...part} ref={wave.area} data-slot="dj-booth-view" />}
        >
          <div
            ref={host}
            data-slot="dj-booth-stage"
            data-state={renderer}
            tabIndex={-1}
            className="touch-none outline-none"
            {...hands}
          />
          <div data-slot="dj-booth-shade" aria-hidden="true" className="pointer-events-none absolute inset-0" />
          <DjBoothConsole
            engine={booth.engine}
            values={booth.values}
            legends={legends}
            labels={labels}
            pitchRange={pitchRange}
            disabled={disabled}
            person={booth.person}
          />
          <div
            data-slot="dj-booth-chrome"
            className="pointer-events-none absolute inset-0 flex flex-col gap-items p-items"
          >
            <DjBoothBar
              narrow={narrow}
              coarse={coarse}
              title={title ?? labels.title}
              mixer={mixer ?? null}
              live={live}
              camera={camera}
              onCamera={(next) => {
                setOwnCamera(next)
                onCameraChange?.(next)
              }}
              crate={crateOpen}
              onCrate={(open) => {
                crateReturn.current = null
                setCrateOpen(open)
              }}
              waves={waves}
              onWaves={setWaves}
              phones={
                offerPhones
                  ? {
                      name: labels.phonesRoute,
                      content: (
                        <DjBoothPhoneOutput
                          phones={phones}
                          name={labels.phonesRoute}
                          labels={labels}
                          disabled={disabled || !booth.powered}
                        />
                      ),
                    }
                  : null
              }
              shortcuts={
                shortcuts
                  ? {
                      name: labels.shortcuts,
                      render: (popover, trigger) => (
                        <DjBoothShortcuts
                          legends={legends}
                          labels={labels}
                          controller={popover}
                          trigger={trigger}
                          triggerClassName="rounded-full"
                        />
                      ),
                    }
                  : null
              }
              recorder={
                offerRecording
                  ? {
                      state: recorderState,
                      supported: canRecord,
                      ready: booth.powered && !disabled,
                      start: () => {
                        if (engine) recorder.start(engine)
                      },
                      stop: () => {
                        recorder.stop()
                      },
                    }
                  : null
              }
              fullscreen={fullscreen}
              actions={actions}
              labels={labels}
            />
            <div className="relative flex min-h-0 flex-1 flex-col gap-items">
              <DjBoothLoading maps={voice.maps} model={voice.model} labels={labels} />
              {subtitles ? (
                <DjBoothPlan plan={shownPlan} values={booth.values} legends={legends} planLabel={labels.plan} />
              ) : null}
              <div className="flex-1" />
              {subtitles ? <DjBoothSubtitles lines={lines} /> : null}
              {narrow ? null : dock}
              {narrow ? null : crateParts}
            </div>
          </div>
          {booth.powered ? null : (
            <div data-slot="dj-booth-power" className="absolute inset-0 grid place-items-center">
              <Button size="lg" disabled={disabled || !booth.engine} onClick={booth.power} className="rounded-full">
                <PowerIcon />
                {labels.power}
              </Button>
            </div>
          )}
          {offerMusic ? (
            <div
              data-slot="dj-booth-drop"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 hidden place-items-center rounded-(--dj-booth-radius,var(--surface-radius)) border-2 border-dashed border-primary bg-background/80 text-title-sm in-data-dragging:grid in-data-drag-reject:border-destructive"
            >
              <span className="in-data-drag-reject:hidden">{labels.dropMusic}</span>
              <span className="hidden in-data-drag-reject:inline">{labels.dropOnlyAudio}</span>
            </div>
          ) : null}
        </FileInputDropzone>
        {narrow ? <div className="p-items">{dock}</div> : null}
        {narrow ? crateParts : null}
      </FileInput>
      {children}
    </DjBoothRoot>
  )
}

export { DjBooth, djBoothLabels, djBoothLegends }
export type { DjBoothLabels, DjBoothProps, DjBoothState }
