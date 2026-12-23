import { announce, createChange, definePrimitive, type ChangeDetails } from "@ui-sdk/core"

import { settled, unavailable } from "@/lib/action-refusal"
import {
  type DurationBareNumber,
  type DurationUnits,
  formatDuration,
  ParsedDurationKind,
  parseDuration,
} from "@/lib/duration-text"
import { isElementOf } from "@/lib/narrow"
import { ChangeReason } from "@/lib/change-reason"

type DurationValueChangeReason =
  | typeof ChangeReason.inputChange
  | typeof ChangeReason.reset
  | typeof ChangeReason.imperative

type DurationInputText = {
  /** Why the field is invalid when what's typed isn't a duration. */
  invalid: string
  /** Why it's invalid below `min`, which comes formatted; `invalid` by default. */
  tooShort?: (min: string) => string
  /** Why it's invalid above `max`, which comes formatted; `invalid` by default. */
  tooLong?: (max: string) => string
  /** What a screen reader hears when leaving the field turns a bare number into a time; the time by default. */
  duration?: (seconds: number, formatted: string) => string
}

/** Whole seconds, `null` for an empty field, or typed text that isn't a duration, which a schema can then refuse. */
type DurationFormValue = number | string | null

type DurationInputOptions = {
  /** The duration in whole seconds, or `null`. */
  value?: number | null
  defaultValue?: number | null
  /** Runs with the seconds, or `null` while the text is empty or isn't a duration. */
  onValueChange?: (value: number | null, details: ChangeDetails<DurationValueChangeReason>) => void
  /** `FormField`'s binding, which keeps text that isn't a duration. Wins over `value`. */
  formValue?: DurationFormValue
  onFormValueChange?: (value: DurationFormValue) => void
  units?: DurationUnits
  bareNumber?: DurationBareNumber
  /** In seconds. A value outside is flagged, never clamped. */
  min?: number
  max?: number
  messages?: DurationInputText
  disabled?: boolean
  readOnly?: boolean
}

export const DurationProblem = {
  invalid: "invalid",
  tooShort: "too-short",
  tooLong: "too-long",
} as const
export type DurationProblem = (typeof DurationProblem)[keyof typeof DurationProblem]

type DurationInputState = {
  value: number | null
  /** What's typed and the seconds it stands for, shown as long as the value still agrees. */
  draft: { text: string; seconds: number | null } | null
  settled: boolean
  units: DurationUnits
  min: number | undefined
  max: number | undefined
  disabled: boolean
  readOnly: boolean
}

function shownText({ value, draft, units }: DurationInputState) {
  if (draft && draft.seconds === value) return draft.text
  return value === null ? "" : formatDuration(value, units)
}

function problemOf(state: DurationInputState): DurationProblem | undefined {
  if (state.value === null) return shownText(state).trim() === "" ? undefined : "invalid"
  if (state.min !== undefined && state.value < state.min) return "too-short"
  if (state.max !== undefined && state.value > state.max) return "too-long"
  return undefined
}

function controlled(options: DurationInputOptions): Partial<DurationInputState> {
  const { formValue, value } = options
  if (typeof formValue === "string") return { value: null, draft: { text: formValue, seconds: null } }
  if (formValue !== undefined) return { value: formValue }
  return value === undefined ? {} : { value }
}

const configOf = (options: DurationInputOptions) => ({
  units: options.units ?? "hms",
  min: options.min,
  max: options.max,
  disabled: options.disabled ?? false,
  readOnly: options.readOnly ?? false,
})

type Change = { reason: DurationValueChangeReason; event?: Event }

const durationInput = definePrimitive({
  name: "duration-input",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    formValue: "value",
    onFormValueChange: "callback",
    units: "string",
    bareNumber: "string",
    min: "number",
    max: "number",
    messages: "value",
    disabled: "boolean",
    readOnly: "boolean",
  },
  controlled: ["value"],
  state: (options: DurationInputOptions): DurationInputState => ({
    value: options.defaultValue ?? null,
    draft: null,
    settled: true,
    ...configOf(options),
    ...controlled(options),
  }),
  sync: (options) => ({ ...configOf(options), ...controlled(options) }),
  api: (context) => {
    const change = createChange(context)
    let lastFormValue = context.options().formValue
    context.onOptions(({ formValue }) => {
      const wasText = typeof lastFormValue === "string"
      lastFormValue = formValue
      if (wasText && formValue === null) context.store.set({ draft: null })
    })

    const parse = (text: string) => parseDuration(text, context.options())
    const write = (value: number | null, call: Change) =>
      value === context.store.get().value ? true : change("value", value, call)
    const report = (value: DurationFormValue) => context.options().onFormValueChange?.(value)

    const set = (value: number | null, action: string, call: Change) => {
      if (!settled(write(value, call), action, call)) return false
      context.store.set({ draft: null, settled: true })
      report(value)
      return true
    }

    const api = {
      type(text: string, event?: Event) {
        const parsed = parse(text)
        const seconds = parsed.kind === ParsedDurationKind.duration ? parsed.seconds : null
        const { draft, settled: wasSettled } = context.store.get()
        context.store.set({ draft: { text, seconds }, settled: false })
        if (!write(seconds, { reason: "input-change", event })) {
          context.store.set({ draft, settled: wasSettled })
          return false
        }
        report(parsed.kind === ParsedDurationKind.invalid ? text : seconds)
        return true
      },
      /** Formats what's typed, as leaving the field does; a bare number that reads as another time is announced. */
      settle() {
        const { draft, value, units } = context.store.get()
        const text = draft && draft.seconds === value ? draft.text : ""
        const parsed = parse(text)
        if (parsed.kind === ParsedDurationKind.invalid) {
          context.store.set({ settled: true })
          return
        }
        context.store.set({ draft: null, settled: true })
        if (parsed.kind !== ParsedDurationKind.duration || !parsed.bare) return
        const formatted = formatDuration(parsed.seconds, units)
        announce(context.options().messages?.duration?.(parsed.seconds, formatted) ?? formatted)
      },
      /** Takes whole seconds, or `null` for none. */
      setValue(value: unknown, event?: Event) {
        const call = { reason: "imperative", event } as const
        if (value !== null && !(typeof value === "number" && Number.isInteger(value) && value >= 0)) {
          return unavailable("setValue", "takes whole seconds or null", call)
        }
        return set(value, "setValue", call)
      },
      // Workaround: UI SDK's bridge (0.1.0-beta.25) reads text for a numeric `setValue` as its leading number, so "1:30"
      // would arrive as 1.
      /** Takes a time as a person types it, like `1:02:30`. */
      setText(text: unknown, event?: Event) {
        const call = { reason: "imperative", event } as const
        const parsed = parse(typeof text === "string" ? text : "?")
        if (parsed.kind === ParsedDurationKind.invalid) return unavailable("setText", "takes a time like 1:30", call)
        return set(parsed.kind === ParsedDurationKind.duration ? parsed.seconds : null, "setText", call)
      },
      reset() {
        context.store.set({ draft: null, settled: true })
        const value = context.options().defaultValue ?? null
        if (write(value, { reason: "reset" })) report(value)
      },
      /** Why it's invalid, or an empty string. */
      message() {
        const state = context.store.get()
        const problem = problemOf(state)
        if (problem === undefined) return ""
        const { messages } = context.options()
        const bound = problem === DurationProblem.tooShort ? state.min : state.max
        const explain = problem === DurationProblem.tooShort ? messages?.tooShort : messages?.tooLong
        const invalid = messages?.invalid ?? problem
        if (problem === DurationProblem.invalid || bound === undefined) return invalid
        return explain?.(formatDuration(bound, state.units)) ?? invalid
      },
    }
    return api
  },
  slots: (slot) => ({
    root: slot<{}, { value: number | null }>({
      state: (state) => ({ value: state.value }),
      attrs: (state) => ({
        value: shownText(state),
        disabled: state.disabled ? "" : undefined,
        readonly: state.readOnly ? "" : undefined,
        "data-problem": state.settled ? problemOf(state) : undefined,
      }),
      on: {
        input: (event, { api, el }) => {
          if (isElementOf(el, "HTMLInputElement")) api.type(el.value, event)
        },
        focusout: (_event, { api }) => {
          api.settle()
        },
        keydown: (event, { api }) => {
          const keyboard = event
          if (keyboard.key === "Enter" && !keyboard.isComposing) api.settle()
        },
      },
      bind: (el, part) => {
        if (!isElementOf(el, "HTMLInputElement")) return undefined
        const input = el
        const validate = () => {
          input.setCustomValidity(part.api.message())
        }
        const onReset = (event: Event) => {
          if (event.target === input.form) part.api.reset()
        }
        validate()
        const unsubscribe = part.store.subscribe(validate)
        document.addEventListener("reset", onReset)
        return () => {
          unsubscribe()
          document.removeEventListener("reset", onReset)
        }
      },
    }),
  }),
  agent: { actions: ["setValue", "setText"] },
})

export { durationInput }
export type {
  DurationFormValue,
  DurationInputOptions,
  DurationInputState,
  DurationInputText,
  DurationValueChangeReason,
}
