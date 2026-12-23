import { cleanup, render, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { createParts } from "@ui-sdk/react/primitive"
import { afterEach, expect, test, vi } from "vitest"

import type { DjEngine, Track } from "@/components/ui/dj-booth-engine"
import { RecordPhase, type FolderFile } from "@/components/ui/dj-booth-library"
import { djBooth, type BoothAction } from "@/components/ui/dj-booth-primitive"
import type { BoothLibrary } from "@/components/ui/dj-booth-shelf"
import type { DeckId } from "@/components/ui/dj-booth-view"
import { useDjBoothMusic } from "@/components/ui/use-dj-booth-music"

const { Root } = createParts(djBooth, { root: "div" })
const agent = createAgent()
const sampleRate = 22050

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function beat(bpm: number, seconds: number) {
  const samples = new Float32Array(sampleRate * seconds)
  const period = Math.round((60 / bpm) * sampleRate)
  for (let start = 0; start < samples.length; start += period) {
    let phase = 0
    for (let index = 0; index < 0.25 * sampleRate && start + index < samples.length; index++) {
      const time = index / sampleRate
      phase += (2 * Math.PI * (50 + 100 * Math.exp(-time / 0.03))) / sampleRate
      samples[start + index] = 0.9 * Math.exp(-time / 0.1) * Math.sin(phase)
    }
  }
  return samples
}

const bufferOf = (samples: Float32Array) => ({
  sampleRate,
  length: samples.length,
  duration: samples.length / sampleRate,
  numberOfChannels: 1,
  getChannelData: () => samples,
})

class FakeDecoder {
  decodeAudioData(data: ArrayBuffer) {
    const text = new TextDecoder().decode(data)
    if (text === "beat") return Promise.resolve(bufferOf(beat(124, 20)))
    if (text === "drone") return Promise.resolve(bufferOf(new Float32Array(sampleRate * 20).fill(0.1)))
    return Promise.reject(new Error("unknown format"))
  }
}

/** A server: each path answers with a body, a status, or fails the way a CORS refusal does. */
function serve(routes: Record<string, string | number | Error>, hold: Promise<void> = Promise.resolve()) {
  const fetched: string[] = []
  vi.stubGlobal("fetch", async (url: URL) => {
    fetched.push(url.href)
    await hold
    const route = routes[url.pathname]
    if (route === undefined) return Promise.reject(new TypeError("Failed to fetch"))
    if (route instanceof Error) return Promise.reject(route)
    if (typeof route === "number") return Promise.resolve(new Response("", { status: route }))
    return Promise.resolve(new Response(route, { headers: { "content-type": "audio/mpeg" } }))
  })
  return fetched
}

function fakeEngine() {
  const decks: Record<DeckId, { track: Track | null; needleDown: boolean }> = {
    a: { track: null, needleDown: false },
    b: { track: null, needleDown: false },
  }
  const load = vi.fn((deck: DeckId, track: Track) => {
    decks[deck].track = track
  })
  const engine = {
    context: { state: "running" },
    now: () => 10,
    read: () => 0,
    deck: (deck: DeckId) => decks[deck],
    beat: () => null,
    timeOfBeat: () => null,
    offset: () => 0,
    position: () => 0,
    load,
    listen: () => ({ peak: -6, low: -12, mid: -15, high: -24, limiting: 0 }),
  }
  return { engine: engine as unknown as DjEngine, load }
}

const noFolder: readonly FolderFile[] = []
const nothing = () => undefined

function Booth({
  engine,
  folder = noFolder,
  onAction,
}: {
  engine: DjEngine
  folder?: readonly FolderFile[]
  onAction?: (action: BoothAction) => void
}) {
  const music = useDjBoothMusic([], sampleRate, null, folder)
  const library: BoothLibrary = {
    addUrl: music.addUrl,
    read: music.read,
    shelf: music.shelf,
    jobs: music.jobs,
    folder: folder.length > 0 ? "Music" : null,
  }
  return (
    <Root
      aria-label="Booth"
      engine={engine}
      crate={music.tracks}
      library={library}
      {...(onAction ? { onAction } : {})}
    />
  )
}

const step = (action: string, ...args: unknown[]) => agent.act({ steps: [{ ref: "Booth", action, args }] })

async function fails(message: string, action: string, ...args: unknown[]) {
  const result = await step(action, ...args)
  expect(result.ok, action).toBe(false)
  expect(result.error?.message).toContain(message)
}

type Value = {
  crate: { title: string; bpm: number }[]
  library: {
    folder: string | null
    unread: number
    unreadTitles: string[]
    reading: { title: string; phase: string; reason: string | null }[]
  }
}

const isValue = (value: unknown): value is Value => typeof value === "object" && value !== null && "library" in value

function boothValue(): Value {
  const value = agent.snapshot().find((each) => each.label === "Booth")?.value
  if (!isValue(value)) throw new Error("The booth has no value")
  return value
}

const soon = { timeout: 10_000 }

async function ready() {
  await waitFor(() => {
    expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true)
  }, soon)
}

test("an agent adds a record by URL: it's read on the device and joins the crate with its tempo", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  const hold = Promise.withResolvers<void>()
  const fetched = serve({ "/music/Low_Tide.mp3": "beat" }, hold.promise)
  const onAction = vi.fn()
  render(<Booth engine={fakeEngine().engine} onAction={onAction} />)
  await ready()

  const added = await step("addTrack", "https://archive.test/music/Low_Tide.mp3")
  expect(added.ok).toBe(true)
  expect(JSON.stringify(added)).toContain('Reading \\"Low Tide\\" from archive.test')
  await waitFor(() => {
    expect(boothValue().library.reading).toMatchObject([{ title: "Low Tide", phase: "reading" }])
  })
  hold.resolve()
  await waitFor(() => {
    expect(boothValue().crate).toMatchObject([{ title: "Low Tide" }])
  }, soon)
  expect(boothValue().crate[0]?.bpm).toBeCloseTo(124, 0)
  expect(boothValue().library.reading).toEqual([])
  expect(fetched).toEqual(["https://archive.test/music/Low_Tide.mp3"])
  expect(onAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ controls: [], text: expect.stringMatching(/^Low Tide joins the crate: 124 BPM/) }),
  )
})

test("a title the agent gives names the record", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  serve({ "/a.mp3": "beat" })
  render(<Booth engine={fakeEngine().engine} />)
  await ready()
  expect((await step("addTrack", "https://archive.test/a.mp3", "Sunrise Edit")).ok).toBe(true)
  await waitFor(() => {
    expect(boothValue().crate).toMatchObject([{ title: "Sunrise Edit" }])
  }, soon)
})

test("addTrack fails at once with why for a URL it can't take, and for one already in the crate", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  let arrive: () => void = nothing
  const gate = new Promise<void>((resolve) => {
    arrive = resolve
  })
  vi.stubGlobal("fetch", () => gate.then(() => new Response("beat", { headers: { "content-type": "audio/mpeg" } })))
  render(<Booth engine={fakeEngine().engine} />)
  await ready()

  await fails("takes a full URL", "addTrack", "not a url")
  await fails("takes an http or https URL, not a ftp one", "addTrack", "ftp://archive.test/a.mp3")
  await fails("takes an http or https URL, not a data one", "addTrack", "data:audio/mpeg;base64,AAAA")
  await fails("takes the URL of an audio file", "addTrack", 42)
  await fails("takes a title of up to 120 characters", "addTrack", "https://archive.test/a.mp3", "x".repeat(121))

  expect((await step("addTrack", "https://archive.test/a.mp3")).ok).toBe(true)
  await fails("is already reading https://archive.test/a.mp3", "addTrack", "https://archive.test/a.mp3")
  arrive()
  await waitFor(() => {
    expect(boothValue().crate).toHaveLength(1)
  }, soon)
  await fails('already has https://archive.test/a.mp3 in the crate, as "a"', "addTrack", "https://archive.test/a.mp3")
  expect(boothValue().crate).toHaveLength(1)
})

test("a record that can't be fetched, decoded or mixed is left out, and the snapshot says why", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  serve({ "/gone.mp3": 404, "/notes.mp3": "text", "/drone.mp3": "drone" })
  const onAction = vi.fn()
  render(<Booth engine={fakeEngine().engine} onAction={onAction} />)
  await ready()

  for (const path of ["/cors.mp3", "/gone.mp3", "/notes.mp3", "/drone.mp3"]) {
    expect((await step("addTrack", `https://archive.test${path}`)).ok).toBe(true)
  }
  await waitFor(() => {
    expect(boothValue().library.reading.filter((job) => job.phase === RecordPhase.failed)).toHaveLength(4)
  }, soon)
  expect(boothValue().crate).toEqual([])
  expect(boothValue().library.reading.map((job) => job.reason)).toEqual([
    "couldn't be fetched: the server is unreachable or doesn't let this page read it (CORS)",
    "answered 404",
    "isn't audio this browser can decode",
    "has no steady beat to mix on",
  ])
  expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ text: "gone couldn't be added: it answered 404." }))
})

test("a file over the size limit is refused before it downloads", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response("beat", { headers: { "content-type": "audio/wav", "content-length": "999999999" } })),
  )
  render(<Booth engine={fakeEngine().engine} />)
  await ready()
  expect((await step("addTrack", "https://archive.test/huge.wav")).ok).toBe(true)
  await waitFor(() => {
    expect(boothValue().library.reading).toMatchObject([
      { phase: "failed", reason: "is 954 MB, over the 150 MB limit" },
    ])
  }, soon)
})

const folderFile = (path: string, body: string) => {
  const getFile = vi.fn(() => Promise.resolve(new File([body], path.split("/").at(-1) ?? path)))
  const name = path.split("/").at(-1) ?? path
  const file: FolderFile = {
    id: `folder:${path}`,
    title: name.replace(/\.\w+$/, "").replaceAll("_", " "),
    path,
    file: getFile,
  }
  return { file, getFile }
}

test("the folder's records show unread, findRecords searches them, and load reads one on demand", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  const many = Array.from({ length: 40 }, (_, index) =>
    folderFile(`Set/Track_${String(index + 1).padStart(2, "0")}.mp3`, "beat"),
  )
  const groove = folderFile("Set/Night_Groove.flac", "beat")
  const { engine, load } = fakeEngine()
  const onAction = vi.fn()
  render(<Booth engine={engine} folder={[...many.map((each) => each.file), groove.file]} onAction={onAction} />)
  await ready()

  expect(boothValue().library).toMatchObject({ folder: "Music", unread: 41 })
  expect(boothValue().library.unreadTitles).toHaveLength(12)
  expect(boothValue().crate).toEqual([])

  const found = await step("findRecords", "night")
  expect(JSON.stringify(found)).toContain('"title":"Night Groove","read":false')
  await fails("takes words of a title", "findRecords", "")
  expect(groove.getFile).not.toHaveBeenCalled()

  const loading = await step("load", "A", "Night Groove")
  expect(loading.ok).toBe(true)
  expect(JSON.stringify(loading)).toContain("goes on deck A once it's read")
  await waitFor(() => {
    expect(load).toHaveBeenCalledWith("a", expect.objectContaining({ title: "Night Groove" }))
  }, soon)
  expect(groove.getFile).toHaveBeenCalledTimes(1)
  expect(many.every((each) => each.getFile.mock.calls.length === 0)).toBe(true)
  expect(boothValue().library.unread).toBe(40)
  expect(boothValue().crate).toMatchObject([{ title: "Night Groove" }])
  expect(onAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ text: expect.stringMatching(/^Night Groove \(124 BPM\) is read and on deck A\.$/) }),
  )
})

test("read maps a folder record ahead, and an unknown one fails with why", async () => {
  vi.stubGlobal("OfflineAudioContext", FakeDecoder)
  const first = folderFile("Track_One.mp3", "beat")
  render(<Booth engine={fakeEngine().engine} folder={[first.file]} />)
  await ready()
  await fails("takes a record from the folder that isn't read yet", "read", "Nothing Here")
  expect((await step("read", "Track One")).ok).toBe(true)
  await waitFor(() => {
    expect(boothValue().crate).toMatchObject([{ title: "Track One" }])
  }, soon)
  expect(JSON.stringify(await step("read", "Track One"))).toContain("is already read")
})
