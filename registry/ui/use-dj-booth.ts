import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useSyncExternalStore } from "react"

import {
  createDjEngine,
  SoundState,
  type DjEngine,
  type Motor,
  type MovingControl,
  type Track,
} from "@/components/ui/dj-booth-engine"
import type { BoothAction, DjBoothController } from "@/components/ui/dj-booth-primitive"
import {
  bandIds,
  deckIds,
  knobIds,
  shotFor,
  DeckPart,
  MasterControl,
  ShotKind,
  type DeckId,
  type BoothControl,
  type BoothView,
  type CameraShot,
} from "@/components/ui/dj-booth-view"
import { isOneOf } from "@/lib/narrow"

/** Where the camera looks: onto what was just touched, the DJ's view, or straight down. */
type DjBoothCamera = "follow" | typeof ShotKind.dj | typeof ShotKind.top

type DjBoothSetup = {
  show: (view: BoothView) => void
  camera: DjBoothCamera
  controller: DjBoothController
  pitchRange: number
  motor: Motor
  onDecks: (decks: Record<DeckId, Track | null>) => void
}

const holdFocusMs = 1600
const refreshMs = 250

type Running = { engine: DjEngine | null; powered: boolean }

const idle: Running = { engine: null, powered: false }

function engineStore(pitchRange: number, motor: Motor) {
  let current = idle
  return {
    subscribe: (changed: () => void) => {
      const engine = createDjEngine({ pitchRange, motor })
      const follow = () => {
        current = { engine, powered: engine.context.state === SoundState.running }
        changed()
      }
      engine.context.addEventListener("statechange", follow)
      follow()
      return () => {
        engine.context.removeEventListener("statechange", follow)
        current = idle
        void engine.dispose()
      }
    },
    snapshot: () => current,
  }
}

const serverSnapshot = () => idle

const masterControls = Object.values(MasterControl)

type EngineView = ReturnType<DjEngine["view"]>

function aimed(view: EngineView, control: MovingControl, value: number) {
  if (isOneOf(masterControls, control)) {
    view[control] = value
    return
  }
  const [first, part] = control.split(".")
  const deck = first === "b" ? "b" : "a"
  if (part === DeckPart.pitch) view.decks[deck].pitch = value
  else if (part === DeckPart.fader) view.channels[deck].fader = value
  else if (isOneOf(knobIds, part)) view.channels[deck][part] = value
}

const aimSettleMs = 60

const valuePlaces = 100
const settledAheadSeconds = 0.05

const valueNames = [
  ...deckIds.flatMap((deck) => [
    ...knobIds.map((knob) => `${deck}.${knob}`),
    ...bandIds.map((band) => `${deck}.kill.${band}`),
    `${deck}.cue`,
    `${deck}.fader`,
    `${deck}.pitch`,
    `${deck}.motor`,
  ]),
  ...masterControls,
]

function valuesStore() {
  const current = new Map<string, number>()
  const listeners = new Map<string, Set<() => void>>()
  const set = (name: string, value: number, changed: Set<() => void>) => {
    if (current.get(name) === value) return
    current.set(name, value)
    for (const listener of listeners.get(name) ?? []) changed.add(listener)
  }
  return {
    get: (name: string) => current.get(name) ?? 0,
    subscribe: (name: string, changed: () => void) => {
      const named = listeners.get(name) ?? new Set()
      named.add(changed)
      listeners.set(name, named)
      return () => {
        named.delete(changed)
      }
    },
    sync: (engine: DjEngine) => {
      const time = engine.now() + settledAheadSeconds
      const changed = new Set<() => void>()
      for (const name of valueNames) set(name, Math.round(engine.read(name, time) * valuePlaces) / valuePlaces, changed)
      for (const deck of deckIds)
        set(`${deck}.bar`, engine.read(`${deck}.motor`) > 0.5 ? (engine.beat(deck)?.bar ?? 0) : 0, changed)
      for (const listener of changed) listener()
    },
  }
}

type ValuesStore = ReturnType<typeof valuesStore>

/**
 * Runs a booth's engine (made silent, until `power` from a press starts the sound) and draws it every frame: the
 * camera follows the controls the latest actions touch, and the agent's view of the booth is read four times a second.
 */
function useDjBooth({ show, camera, controller, pitchRange, motor, onDecks }: DjBoothSetup) {
  const store = useMemo(() => engineStore(pitchRange, motor), [pitchRange, motor])
  const { engine, powered } = useSyncExternalStore(store.subscribe, store.snapshot, serverSnapshot)
  const actions = useRef<BoothAction[]>([])
  const focus = useRef<{ controls: readonly BoothControl[]; at: number }>({ controls: [], at: 0 })
  const decks = useRef<Record<DeckId, Track | null>>({ a: null, b: null })
  const refreshed = useRef(0)
  const held = useRef(new Map<BoothControl, number>())
  const aims = useRef(new Map<MovingControl, { value: number; until: number }>())
  const shown = useRef<CameraShot>({ kind: "dj" })
  const values = useMemo(() => valuesStore(), [])
  const person = useMemo(
    () => ({
      shot: (aspect: number) => shotFor(shown.current, aspect),
      hold: (control: BoothControl, on: boolean) => {
        const count = (held.current.get(control) ?? 0) + (on ? 1 : -1)
        if (count > 0) held.current.set(control, count)
        else held.current.delete(control)
      },
      aim: (control: MovingControl, value: number, running: DjEngine) => {
        const latency = (running.context.baseLatency + (running.context.outputLatency || 0)) * 1000
        aims.current.set(control, { value, until: performance.now() + latency + aimSettleMs })
      },
    }),
    [],
  )

  const frame = useEffectEvent((now: number) => {
    if (!engine) return
    const time = engine.now()
    while (actions.current[0] && actions.current[0].until < time) actions.current.shift()
    const moved = actions.current.filter((action) => action.from <= time).flatMap((action) => action.controls)
    if (moved.length > 0) focus.current = { controls: moved, at: now }
    const touched = [...new Set([...moved, ...held.current.keys()])]
    const followed: CameraShot =
      focus.current.controls.length > 0 && now - focus.current.at < holdFocusMs
        ? { kind: ShotKind.closeUp, controls: focus.current.controls }
        : { kind: ShotKind.dj }
    shown.current = camera === "follow" ? followed : { kind: camera }
    const view = engine.view()
    for (const [control, aim] of aims.current) {
      if (aim.until < now) aims.current.delete(control)
      else aimed(view, control, aim.value)
    }
    show({ ...view, camera: shown.current, touched })
    values.sync(engine)
    if (now - refreshed.current > refreshMs) {
      refreshed.current = now
      controller.refresh()
      const next = { a: engine.deck("a").track, b: engine.deck("b").track }
      if (deckIds.some((deck) => next[deck] !== decks.current[deck])) {
        decks.current = next
        onDecks(next)
      }
    }
  })

  useEffect(() => {
    let id = 0
    const tick = (now: number) => {
      frame(now)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
    }
  }, [])

  return {
    engine,
    powered,
    values,
    person,
    /** Starts the sound; call it from a press, as browsers keep audio silent until one. */
    power: () => {
      void engine?.resume()
    },
    /** Marks the controls an action touches, for the camera and the rings. */
    touch: (action: BoothAction) => {
      actions.current = [...actions.current, action].toSorted((first, second) => first.until - second.until)
    },
  }
}

/** One value of the booth, as `valuesStore` holds it; the component re-renders only when that value changes. */
function useBoothValue(values: ValuesStore, name: string) {
  return useSyncExternalStore(
    useCallback((changed: () => void) => values.subscribe(name, changed), [values, name]),
    () => values.get(name),
    () => 0,
  )
}

export { useBoothValue, useDjBooth }
export type { DjBoothCamera, ValuesStore }
