import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ComponentProps } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { DjBoothCrate, djBoothCrateLabels } from "@/components/ui/dj-booth-crate"
import { DjBoothDeckCard, djBoothDeckLabels } from "@/components/ui/dj-booth-deck"
import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import { DjBoothBar, djBoothChromeLabels } from "@/components/ui/dj-booth-floating"
import type { TrackMap } from "@/components/ui/dj-booth-map"
import type { RecorderState } from "@/components/ui/dj-booth-recorder"
import type { BoothLegends } from "@/components/ui/dj-booth-stage"
import type { ValuesStore } from "@/components/ui/use-dj-booth"

afterEach(cleanup)

const agent = createAgent()

function fakeValues(initial: Record<string, number> = {}): ValuesStore {
  const values = new Map(Object.entries(initial))
  return { get: (name) => values.get(name) ?? 0, subscribe: () => () => undefined, sync: () => undefined }
}

const legends = { decks: { a: "A", b: "B" } } as BoothLegends

const map = (camelot: string, grid: TrackMap["grid"] = "tight"): TrackMap => ({
  bpm: 124,
  firstBeat: 0,
  barSeconds: 240 / 124,
  grid,
  bars: [],
  phrases: [1],
  sections: [{ from: 1, to: 8, kind: "intro", energy: 0.4, kick: true }],
  events: [],
  key: { name: "A minor", camelot, confidence: 0.8 },
})

const record = (title: string, bpm: number, trackMap?: TrackMap): Track => ({
  id: title.toLowerCase(),
  title,
  bpm,
  firstBeat: 0,
  buffer: { duration: 240 } as AudioBuffer,
  ...(trackMap ? { map: trackMap } : {}),
})

type BarProps = ComponentProps<typeof DjBoothBar>

function bar(overrides: Partial<BarProps> = {}) {
  const props: BarProps = {
    narrow: false,
    coarse: false,
    title: "DJ booth",
    mixer: null,
    live: false,
    camera: "follow",
    onCamera: vi.fn(),
    crate: false,
    onCrate: vi.fn(),
    waves: true,
    onWaves: vi.fn(),
    phones: { name: "Phones output", content: <p>Outputs</p> },
    shortcuts: null,
    recorder: {
      state: { phase: "idle", recording: null },
      supported: true,
      ready: true,
      start: vi.fn(),
      stop: vi.fn(),
    },
    fullscreen: { full: false, enabled: true, toggle: vi.fn() },
    actions: null,
    labels: djBoothChromeLabels,
    ...overrides,
  }
  function Bar() {
    const [camera, setCamera] = useState(props.camera)
    const [crate, setCrate] = useState(props.crate)
    return (
      <DjBoothBar
        {...props}
        camera={camera}
        onCamera={(next) => {
          setCamera(next)
          props.onCamera(next)
        }}
        crate={crate}
        onCrate={(open) => {
          setCrate(open)
          props.onCrate(open)
        }}
      />
    )
  }
  render(<Bar />)
  return props
}

describe("the bar over the stage", () => {
  test("says who is mixing, and changes the camera, crate, waves and full screen", async () => {
    const user = userEvent.setup()
    const props = bar({ live: true, mixer: "The demo mix" })
    expect(screen.getAllByText("The demo mix is mixing").length).toBeGreaterThan(0)

    await user.click(screen.getByRole("button", { name: "From above" }))
    expect(props.onCamera).toHaveBeenLastCalledWith("top")
    await user.click(screen.getByRole("button", { name: "Crate" }))
    expect(props.onCrate).toHaveBeenLastCalledWith(true)
    await user.click(screen.getByRole("button", { name: "Waves" }))
    expect(props.onWaves).toHaveBeenLastCalledWith(false, expect.anything())
    await user.click(screen.getByRole("button", { name: "Full screen" }))
    expect(props.fullscreen.toggle).toHaveBeenCalled()
  })

  test("records the set, shows how long while it records, and offers the file once it stops", async () => {
    const user = userEvent.setup()
    const props = bar()
    await user.click(screen.getByRole("button", { name: "Record the set" }))
    expect(props.recorder?.start).toHaveBeenCalled()
    cleanup()

    const recording: RecorderState = { phase: "recording", since: Date.now() - 65_000, recording: null }
    const live = bar({ recorder: { ...props.recorder!, state: recording } })
    const stop = screen.getByRole("button", { name: "Stop recording" })
    expect(stop.textContent).toBe("1:05")
    expect(screen.queryByRole("button", { name: "Download the recording" })).toBeNull()
    await user.click(stop)
    expect(live.recorder?.stop).toHaveBeenCalled()
    cleanup()

    const done: RecorderState = { phase: "idle", recording: { url: "blob:set", name: "set.m4a", seconds: 65 } }
    bar({ recorder: { ...props.recorder!, state: done } })
    expect(screen.getByRole("button", { name: "Download the recording" })).toBeTruthy()
  })

  test("can't record before the sound is on, and hides what the browser can't do", () => {
    bar({
      recorder: {
        state: { phase: "idle", recording: null },
        supported: true,
        ready: false,
        start: vi.fn(),
        stop: vi.fn(),
      },
    })
    expect(screen.getByRole("button", { name: "Record the set" }).getAttribute("aria-disabled")).toBe("true")
    cleanup()

    bar({ recorder: null, fullscreen: { full: false, enabled: false, toggle: vi.fn() }, phones: null })
    expect(screen.queryByRole("button", { name: "Record the set" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Phones output" })).toBeNull()
  })

  test("a narrow booth keeps the camera and crate, and moves the rest into More", async () => {
    const user = userEvent.setup()
    const props = bar({ narrow: true })
    expect(screen.getByRole("group", { name: "Camera" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Crate" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Waves" })).toBeNull()

    await user.click(screen.getByRole("button", { name: "More" }))
    const menu = await screen.findByRole("menu", { name: "More" })
    expect(within(menu).getByRole("menuitem", { name: "Phones output" })).toBeTruthy()
    await user.click(within(menu).getByRole("menuitemcheckbox", { name: "Waves" }))
    expect(props.onWaves).toHaveBeenLastCalledWith(false, expect.anything())
  })

  test("an agent finds the camera and the tools by name and sets them", async () => {
    const props = bar()
    await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Camera")).toBe(true))
    const labels = agent.snapshot().map((each) => each.label)
    expect(labels).toEqual(expect.arrayContaining(["Camera", "Crate", "Waves", "Record the set", "Full screen"]))

    const result = await agent.act({
      steps: [
        { ref: "Camera", action: "setValue", args: [["dj"]] },
        { ref: "Crate", action: "setPressed", args: [true] },
      ],
    })
    expect(result.ok, result.error?.message).toBe(true)
    expect(props.onCamera).toHaveBeenLastCalledWith("dj")
    expect(props.onCrate).toHaveBeenLastCalledWith(true)
  })
})

const titles = () =>
  [...document.querySelectorAll('[data-slot="dj-booth-crate-record"]')].map(
    (row) => row.querySelector("span")?.textContent,
  )

describe("the crate", () => {
  const crate = [record("Low Tide", 124, map("8A")), record("Night Bus", 126, map("9A", "loose")), record("Dawn", 122)]

  function mount(overrides: Partial<ComponentProps<typeof DjBoothCrate>> = {}) {
    const engine = { load: vi.fn() }
    render(
      <DjBoothCrate
        open
        onOpenChange={vi.fn()}
        crate={crate}
        decks={{ a: crate[0]!, b: null }}
        engine={engine as unknown as DjEngine}
        values={fakeValues()}
        legends={legends}
        labels={djBoothCrateLabels}
        disabled={false}
        returnFocus={() => null}
        shelf={[]}
        read={() => ({ refused: "nothing to read" })}
        {...overrides}
      />,
    )
    return engine
  }

  test("shows each record's tempo, key and a loose grid, and which deck has it", () => {
    mount()
    const night = screen.getByText("Night Bus").closest("li")!
    expect(within(night).getByText("≈126 BPM")).toBeTruthy()
    expect(within(night).getByText("9A")).toBeTruthy()
    expect(within(night).getByText("Loose tempo")).toBeTruthy()
    const low = screen.getByText("Low Tide").closest("li")!
    expect(within(low).getByText("On A")).toBeTruthy()
  })

  test("loads a record on a deck, but not where it already is or on a deck on air", async () => {
    const user = userEvent.setup()
    const engine = mount({ values: fakeValues({ "b.motor": 1 }) })
    expect(screen.getByRole("button", { name: "Load Low Tide on A" })).toHaveProperty("disabled", true)
    expect(screen.getByRole("button", { name: "Load Dawn on B" })).toHaveProperty("disabled", true)

    await user.click(screen.getByRole("button", { name: "Load Dawn on A" }))
    expect(engine.load).toHaveBeenCalledWith("a", crate[2])
  })

  test("finds a record by title, tempo or key", async () => {
    const user = userEvent.setup()
    mount()
    const search = screen.getByRole("searchbox", { name: "Search the crate" })
    await user.type(search, "night")
    expect(titles()).toEqual(["Night Bus"])
    await user.clear(search)
    await user.type(search, "122")
    expect(titles()).toEqual(["Dawn"])
    await user.clear(search)
    await user.type(search, "8a")
    expect(titles()).toEqual(["Low Tide"])
    await user.clear(search)
    await user.type(search, "jazz")
    expect(screen.getByText("No record matches.")).toBeTruthy()
  })
})

function mountDeck(track: Track | null, onChooseRecord = vi.fn()) {
  render(
    <DjBoothDeckCard
      deck="a"
      letter="A"
      engine={null}
      values={fakeValues({ "a.pitch": 0.25 })}
      track={track}
      pitchRange={0.08}
      labels={djBoothDeckLabels}
      disabled={false}
      waves
      planBars={[]}
      playhead={null}
      onChooseRecord={onChooseRecord}
    />,
  )
  return onChooseRecord
}

describe("a deck's card", () => {
  test("names its record and opens the crate from it, with the tempo now and the key", async () => {
    const user = userEvent.setup()
    const choose = mountDeck(record("Low Tide", 124, map("8A")))
    const card = screen.getByRole("region", { name: "Deck A" })
    expect(within(card).getByText("126.5 BPM")).toBeTruthy()
    expect(within(card).getByText("8A")).toBeTruthy()
    await user.click(within(card).getByRole("button", { name: "A record: Low Tide" }))
    expect(choose).toHaveBeenCalledWith("a", expect.any(HTMLElement))
  })

  test("an empty deck asks for a record, and a record still being read says so", () => {
    mountDeck(null)
    expect(screen.getByText(djBoothDeckLabels.emptyDeck)).toBeTruthy()
    expect(screen.getByRole("button", { name: "A Play" })).toHaveProperty("disabled", true)
    cleanup()
    mountDeck(record("Low Tide", 124))
    expect(screen.getByText(djBoothDeckLabels.readingRecord)).toBeTruthy()
  })
})
