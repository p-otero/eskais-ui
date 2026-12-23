import { Button as ButtonPrimitive } from "@ui-sdk/react/button"
import { Slider, SliderControl, SliderThumb, SliderTrack } from "@ui-sdk/react/slider"
import { Toggle as TogglePrimitive } from "@ui-sdk/react/toggle"
import { memo, useState, type ReactNode } from "react"

import type { DjEngine, MovingControl } from "@/components/ui/dj-booth-engine"
import { nudge, press, turn } from "@/components/ui/dj-booth-hands"
import type { BoothLegends } from "@/components/ui/dj-booth-stage"
import { bandIds, deckIds, knobIds, type BoothControl } from "@/components/ui/dj-booth-view"
import { useBoothValue, type ValuesStore } from "@/components/ui/use-dj-booth"

/** Accessible labels of a person's controls; each is said after the deck's letter, as "A Fader". */
type DjBoothConsoleLabels = {
  fader: string
  pitch: string
  play: string
  pushAhead: string
  holdBack: string
}

type Person = {
  hold: (control: BoothControl, on: boolean) => void
  aim: (control: MovingControl, value: number, engine: DjEngine) => void
}

const ControlKind = { level: "level", pitch: "pitch", press: "press" } as const
type ControlKind = (typeof ControlKind)[keyof typeof ControlKind]

type Focused = { control: BoothControl; name: string; kind: ControlKind }

type ControlProps = {
  control: BoothControl
  name: string
  kind: ControlKind
  engine: DjEngine | null
  values: ValuesStore
  person: Person
  pitchRange: number
  disabled: boolean
  onFocused: (focused: Focused | null) => void
}

const isMoving = (control: BoothControl): control is MovingControl =>
  !control.includes(".kill.") &&
  !control.endsWith(".cue") &&
  !control.endsWith(".start") &&
  !control.endsWith(".platter")

function shown(kind: ControlKind, value: number, pitchRange: number) {
  if (kind === ControlKind.pitch) {
    const percent = value * pitchRange * 100
    return `${percent >= 0 ? "+" : ""}${percent.toFixed(2)} %`
  }
  if (kind === ControlKind.press) return value > 0.5 ? "●" : "○"
  return String(Math.round(value * 100))
}

// Perf: each control reads only its own value, so a fader that moves re-renders one slider, not the console.
const BoothControlInput = memo(function BoothControlInput({
  control,
  name,
  kind,
  engine,
  values,
  person,
  pitchRange,
  disabled,
  onFocused,
}: ControlProps) {
  const value = useBoothValue(values, control)
  const focus = {
    onFocus: () => {
      person.hold(control, true)
      onFocused({ control, name, kind })
    },
    onBlur: () => {
      person.hold(control, false)
      onFocused(null)
    },
  }
  if (kind === ControlKind.press || !isMoving(control)) {
    return (
      <div {...focus}>
        <TogglePrimitive
          aria-label={name}
          disabled={disabled}
          pressed={value > 0.5}
          onPressedChange={() => {
            if (!engine) return
            press(engine, control)
            values.sync(engine)
          }}
        />
      </div>
    )
  }
  return (
    <div {...focus}>
      <Slider
        value={value}
        min={kind === ControlKind.pitch ? -1 : 0}
        max={1}
        step={kind === ControlKind.pitch ? 0.005 : 0.01}
        disabled={disabled}
        format={(next) => shown(kind, next, pitchRange)}
        onValueChange={(next) => {
          if (!engine) return
          turn(engine, control, next)
          person.aim(control, next, engine)
          values.sync(engine)
        }}
      >
        <SliderControl>
          <SliderTrack>
            <SliderThumb aria-label={name} />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  )
})

function Caption({ focused, values, pitchRange }: { focused: Focused; values: ValuesStore; pitchRange: number }) {
  const value = useBoothValue(values, focused.control)
  return (
    <div
      data-slot="dj-booth-caption"
      aria-hidden="true"
      className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 rounded-control bg-background/85 px-inset-chip py-inset-chip font-mono text-caption text-foreground shadow-control"
    >
      {`${focused.name} ${shown(focused.kind, value, pitchRange)}`}
    </div>
  )
}

type ConsoleProps = {
  engine: DjEngine | null
  values: ValuesStore
  legends: BoothLegends
  labels: DjBoothConsoleLabels
  pitchRange: number
  disabled: boolean
  person: Person
}

/**
 * A person's way to play the booth without the stage: every knob and fader as a slider, every button as a toggle,
 * read by screen readers and moved with the keyboard; the focused one rings on the stage and shows its value. Agents
 * play through the booth's own actions, so these stay out of their view.
 */
function DjBoothConsole({ engine, values, legends, labels, pitchRange, disabled, person }: ConsoleProps): ReactNode {
  const [focused, setFocused] = useState<Focused | null>(null)
  const off = disabled || !engine
  const shared = { engine, values, person, pitchRange, disabled: off, onFocused: setFocused }
  const control = (id: BoothControl, name: string, kind: ControlKind = "level") => (
    <BoothControlInput key={id} control={id} name={name} kind={kind} {...shared} />
  )

  return (
    <>
      <div data-slot="dj-booth-console" data-agent-hidden="" className="sr-only">
        {deckIds.map((deck) => {
          const letter = legends.decks[deck]
          return (
            <fieldset key={deck} aria-label={letter}>
              {knobIds.map((knob) => control(`${deck}.${knob}`, `${letter} ${legends[knob]}`))}
              {bandIds.map((band) =>
                control(`${deck}.kill.${band}`, `${letter} ${legends[band]} ${legends.kill}`, "press"),
              )}
              {control(`${deck}.cue`, `${letter} ${legends.cue}`, "press")}
              {control(`${deck}.fader`, `${letter} ${labels.fader}`)}
              {control(`${deck}.pitch`, `${letter} ${labels.pitch}`, "pitch")}
              {[true, false].map((ahead) => (
                <ButtonPrimitive
                  key={String(ahead)}
                  disabled={off}
                  onClick={() => {
                    if (engine) nudge(engine, deck, ahead)
                  }}
                >
                  {`${letter} ${ahead ? labels.pushAhead : labels.holdBack}`}
                </ButtonPrimitive>
              ))}
            </fieldset>
          )
        })}
        {control("crossfader", legends.crossfader)}
        {control("master", legends.master)}
        {control("cueMix", legends.cueMix)}
        {control("phones", legends.phones)}
      </div>
      {focused ? <Caption focused={focused} values={values} pitchRange={pitchRange} /> : null}
    </>
  )
}

export { DjBoothConsole }
export type { DjBoothConsoleLabels }
