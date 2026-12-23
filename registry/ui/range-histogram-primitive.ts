import { createChange, definePrimitive, type ChangeDetails } from "@ui-sdk/core"
import type { SliderValueChangeReason } from "@ui-sdk/react/slider"

import { settled, unavailable } from "@/lib/action-refusal"
import { ChangeReason } from "@/lib/change-reason"
import type { NumberRange } from "@/lib/histogram-buckets"
import { stringOf } from "@/lib/narrow"

/** Why a range histogram's value changed: a thumb let go, typed ends committed, or a call with no press behind it. */
type RangeHistogramChangeReason = SliderValueChangeReason | typeof ChangeReason.inputCommit

type RangeHistogramOptions = {
  /** The range that filters; `null` holds every value. */
  value?: NumberRange | null
  defaultValue?: NumberRange | null
  /** Runs once a range is chosen: a thumb is let go, a typed end is committed, or an agent sets it. */
  onValueChange?: (value: NumberRange | null, details: ChangeDetails<RangeHistogramChangeReason>) => void
  /** The lowest and highest values the buckets hold; `null` without buckets. */
  domain?: NumberRange | null
  disabled?: boolean | undefined
}

type RangeHistogramState = {
  value: NumberRange | null
  domain: NumberRange | null
  disabled: boolean
}

type Call = { reason: RangeHistogramChangeReason; event?: Event | undefined }

const imperative: Call = { reason: ChangeReason.imperative }

// Security: an agent's arguments arrive unchecked; only a call that carries a real event is a person's.
const callOf = (call: Call | undefined): Call => (call?.event instanceof Event ? call : imperative)

const sameRange = (a: NumberRange | null, b: NumberRange | null) =>
  a === b || (a !== null && b !== null && a.min === b.min && a.max === b.max)

/** A range that holds the whole domain filters nothing, so it reads as `null`; reversed ends are put in order. */
function normalizeRange(min: number, max: number, domain: NumberRange | null): NumberRange | null {
  const range = min <= max ? { min, max } : { min: max, max: min }
  return domain && range.min <= domain.min && range.max >= domain.max ? null : range
}

function numberArgument(action: string, name: string, value: unknown): number {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value
  if (typeof number !== "number" || !Number.isFinite(number))
    throw new RangeError(`\`${action}\` takes a number for ${name}, not "${stringOf(value)}".`)
  return number
}

/**
 * A number range over a histogram. Agents set both ends in the values' own unit (`setRange(100, 500)`), or `clear`
 * it to hold every value; the state says the range and the domain the buckets cover.
 */
const rangeHistogram = definePrimitive({
  name: "range-histogram",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    domain: "value",
    disabled: "boolean",
  },
  controlled: ["value"],
  state: (options: RangeHistogramOptions): RangeHistogramState => ({
    value: options.value !== undefined ? options.value : (options.defaultValue ?? null),
    domain: options.domain ?? null,
    disabled: options.disabled ?? false,
  }),
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    domain: options.domain ?? null,
    disabled: options.disabled ?? false,
  }),
  api: (context) => {
    const change = createChange(context)
    const write = (next: NumberRange | null, action: string, call: Call) => {
      const state = context.store.get()
      if (state.disabled) return unavailable(action, "isn't available: the range is disabled", call)
      if (sameRange(next, state.value)) return true
      return settled(change("value", next, call), action, call)
    }
    return {
      /** Filters to the values from `min` to `max`, both included, in the values' unit. */
      setRange(min: unknown, max: unknown, call?: Call) {
        const from = numberArgument("setRange", "min", min)
        const to = numberArgument("setRange", "max", max)
        return write(normalizeRange(from, to, context.store.get().domain), "setRange", callOf(call))
      },
      /** Holds every value again. */
      clear(call?: Call) {
        return write(null, "clear", callOf(call))
      },
    }
  },
  slots: (slot) => ({
    root: slot({
      role: "group",
      attrs: (state) => ({
        "data-disabled": state.disabled ? "" : undefined,
        "data-filtered": state.value === null ? undefined : "",
      }),
    }),
  }),
  agent: { actions: ["setRange", "clear"] },
})

export { normalizeRange, rangeHistogram, sameRange }
export type { RangeHistogramChangeReason, RangeHistogramOptions, RangeHistogramState }
