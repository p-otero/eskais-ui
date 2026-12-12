import { createChange, definePrimitive, type ChangeDetails } from "@ui-sdk/core"

import {
  SignatureKind,
  isEmptySignature,
  paintStroke,
  paintStrokes,
  pressureOf,
  strokeWidth,
  type SignaturePoint,
  type SignatureValue,
} from "@/components/ui/signature-pad-strokes"
import { settled, unavailable, type ActionCall } from "@/lib/action-refusal"
import { isElementOf, stringOf } from "@/lib/narrow"

/**
 * Why the signature or its mode changed: a stroke ended, Undo, Clear, the typed name, the mode's switch, or a call
 * (an agent's step, app code). "stroke-end", "undo-press" and "clear-press" aren't in UI SDK's shared vocabulary.
 */
const SignaturePadReason = {
  stroke: "stroke-end",
  undo: "undo-press",
  clear: "clear-press",
  input: "input-change",
  mode: "item-press",
  imperative: "imperative",
} as const
type SignaturePadReason = (typeof SignaturePadReason)[keyof typeof SignaturePadReason]

/** Whether the pad takes strokes or a typed name. */
const SignatureMode = { draw: "draw", type: "type" } as const
type SignatureMode = (typeof SignatureMode)[keyof typeof SignatureMode]

type SignaturePadOptions = {
  value?: SignatureValue | null
  defaultValue?: SignatureValue | null
  onValueChange?: (value: SignatureValue | null, details: ChangeDetails<SignaturePadReason>) => void
  mode?: SignatureMode
  defaultMode?: SignatureMode
  onModeChange?: (mode: SignatureMode, details: ChangeDetails<SignaturePadReason>) => void
  disabled?: boolean
  readOnly?: boolean
  /** A stroke's width at middle pressure, in CSS px. @defaultValue 2.5 */
  lineWidth?: number
  /** The family a typed name is drawn in. @defaultValue "cursive" */
  fontFamily?: string
}

const DEFAULT_LINE_WIDTH = 2.5
const DEFAULT_FONT = "cursive"

const isMode = (value: unknown): value is SignatureMode => value === SignatureMode.draw || value === SignatureMode.type

function initialMode(options: SignaturePadOptions): SignatureMode {
  if (options.mode) return options.mode
  if (options.defaultMode) return options.defaultMode
  const value = options.value === undefined ? options.defaultValue : options.value
  return value?.kind === SignatureKind.typed ? SignatureMode.type : SignatureMode.draw
}

const callOf = (event: Event | undefined, reason: SignaturePadReason) =>
  ({ reason: event ? reason : SignaturePadReason.imperative, event }) satisfies ActionCall

function paintTyped(
  context: CanvasRenderingContext2D,
  text: string,
  box: { width: number; height: number },
  family: string,
) {
  context.font = `${String(Math.round(box.height * 0.42))}px ${family}`
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillText(text, box.width / 2, box.height / 2, box.width * 0.92)
}

/**
 * A signature: strokes drawn with a mouse, pen or finger (a pen's pressure sets the width), or a typed name for
 * anyone who can't draw. The drawing surface is an image named by its state; Undo, Clear and the typed name are the
 * keyboard's way in. Agents `type` a name and `undo`; clearing is its own entry, which needs a person.
 */
const signaturePad = definePrimitive({
  name: "signature-pad",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    mode: "string",
    defaultMode: "string",
    onModeChange: "callback",
    disabled: "boolean",
    readOnly: "boolean",
    lineWidth: "number",
    fontFamily: "string",
  },
  state: (options: SignaturePadOptions) => ({
    value: (options.value === undefined ? options.defaultValue : options.value) ?? null,
    mode: initialMode(options),
    disabled: options.disabled ?? false,
    readOnly: options.readOnly ?? false,
    lineWidth: options.lineWidth ?? DEFAULT_LINE_WIDTH,
    fontFamily: options.fontFamily ?? DEFAULT_FONT,
  }),
  sync: (options) => ({
    ...(options.value === undefined ? {} : { value: options.value }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    disabled: options.disabled ?? false,
    readOnly: options.readOnly ?? false,
    lineWidth: options.lineWidth ?? DEFAULT_LINE_WIDTH,
    fontFamily: options.fontFamily ?? DEFAULT_FONT,
  }),
  controlled: ["value", "mode"],
  api: (context) => {
    const change = createChange(context)
    const locked = () => {
      const { disabled, readOnly } = context.store.get()
      return disabled
        ? "isn't available while disabled"
        : readOnly
          ? "isn't available: the signature is read-only"
          : null
    }
    const setValue = (
      value: SignatureValue | null,
      action: string,
      call: ActionCall & { reason: SignaturePadReason },
    ) => settled(change("value", value, call), action, call)

    return {
      /** Adds a finished stroke, drawn on a pad `aspect` times as wide as tall. */
      commitStroke(points: readonly SignaturePoint[], aspect: number, event?: Event) {
        if (points.length === 0 || locked()) return false
        const current = context.store.get().value
        const strokes = current?.kind === SignatureKind.drawn ? current.strokes : []
        return setValue({ kind: SignatureKind.drawn, strokes: [...strokes, points], aspect }, "draw", {
          reason: SignaturePadReason.stroke,
          event,
        })
      },
      /** The typed name as a person types it. */
      setText(text: string, event?: Event) {
        if (locked()) return false
        const value = text === "" ? null : { kind: SignatureKind.typed, text }
        return setValue(value, "type", callOf(event, SignaturePadReason.input))
      },
      setMode(mode: SignatureMode, event?: Event) {
        if (!isMode(mode)) throw new RangeError(`"${stringOf(mode)}" isn't a mode: draw or type.`)
        if (context.store.get().mode === mode) return true
        const call = callOf(event, SignaturePadReason.mode)
        return settled(change("mode", mode, call), "setMode", call)
      },
      /** Signs with a typed name, as the pad's accessible alternative to drawing. */
      type(text: unknown) {
        const why = locked()
        if (why) return unavailable("type", why)
        const name = typeof text === "string" ? text.trim() : ""
        if (name === "") return unavailable("type", "needs a name: pass the text to sign with")
        const call = { reason: SignaturePadReason.imperative }
        if (context.store.get().mode !== SignatureMode.type && !change("mode", SignatureMode.type, call))
          return settled(false, "type")
        const current = context.store.get().value
        if (current?.kind === SignatureKind.typed && current.text === name) return true
        return setValue({ kind: SignatureKind.typed, text: name }, "type", call)
      },
      /** Takes back the last stroke. */
      undo(event?: Event) {
        const call = callOf(event, SignaturePadReason.undo)
        const why = locked()
        if (why) return unavailable("undo", why, call)
        const current = context.store.get().value
        if (current?.kind !== SignatureKind.drawn || current.strokes.length === 0)
          return unavailable("undo", "isn't available: there's no stroke to undo", call)
        const strokes = current.strokes.slice(0, -1)
        return setValue(strokes.length === 0 ? null : { ...current, strokes }, "undo", call)
      },
      /** Empties the pad; already empty, it's done. */
      clear(event?: Event) {
        const call = callOf(event, SignaturePadReason.clear)
        if (isEmptySignature(context.store.get().value)) return true
        const why = locked()
        if (why) return unavailable("clear", why, call)
        return setValue(null, "clear", call)
      },
    }
  },
  slots: (slot) => ({
    root: slot<{}, { empty: boolean; mode: SignatureMode; value: SignatureValue | null }>({
      role: "group",
      state: (state) => ({ empty: isEmptySignature(state.value), mode: state.mode, value: state.value }),
      attrs: (state) => ({
        "data-empty": isEmptySignature(state.value) ? "" : undefined,
        "data-mode": state.mode,
        "data-disabled": state.disabled ? "" : undefined,
        "data-readonly": state.readOnly ? "" : undefined,
      }),
    }),
    surface: slot({
      role: "img",
      attrs: (state) => ({
        "data-mode": state.mode,
        "data-empty": isEmptySignature(state.value) ? "" : undefined,
        "data-drawable": state.mode === SignatureMode.draw && !state.disabled && !state.readOnly ? "" : undefined,
      }),
      bind: (el, part) => {
        if (!isElementOf(el, "HTMLCanvasElement")) return undefined
        const canvas = el
        const context2d = canvas.getContext("2d")
        if (!context2d) return undefined
        const view = canvas.ownerDocument.defaultView ?? window
        let box = { width: 0, height: 0 }
        let color = "currentColor"
        let drawing: SignaturePoint[] | null = null
        let pointer = -1
        let rect = { left: 0, top: 0, width: 1, height: 1 }
        let tail: SignaturePoint | null = null

        const lineWidth = () => part.store.get().lineWidth
        const repaint = () => {
          const ratio = view.devicePixelRatio || 1
          const width = canvas.clientWidth
          const height = canvas.clientHeight
          if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio)
            canvas.height = Math.round(height * ratio)
          }
          box = { width, height }
          color = view.getComputedStyle(canvas).color || color
          context2d.setTransform(ratio, 0, 0, ratio, 0, 0)
          context2d.clearRect(0, 0, width, height)
          const { value } = part.store.get()
          context2d.strokeStyle = color
          context2d.fillStyle = color
          if (value?.kind === SignatureKind.typed) {
            paintTyped(context2d, value.text, box, part.store.get().fontFamily)
          } else if (value) {
            paintStrokes(context2d, value.strokes, box, { color, lineWidth: lineWidth() })
          }
          if (drawing) paintStroke(context2d, drawing, box, lineWidth())
        }

        const pointOf = (event: PointerEvent): SignaturePoint => ({
          x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
          y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
          pressure: pressureOf(event),
        })

        const extend = (point: SignaturePoint) => {
          const previous = drawing?.at(-1)
          if (!drawing || !previous || !tail) return
          drawing.push(point)
          const to = { x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2, pressure: point.pressure }
          context2d.lineWidth = strokeWidth(previous.pressure, lineWidth())
          context2d.beginPath()
          context2d.moveTo(tail.x * box.width, tail.y * box.height)
          context2d.quadraticCurveTo(
            previous.x * box.width,
            previous.y * box.height,
            to.x * box.width,
            to.y * box.height,
          )
          context2d.stroke()
          tail = to
        }

        const drawable = () => {
          const state = part.store.get()
          return state.mode === SignatureMode.draw && !state.disabled && !state.readOnly
        }

        const down = (event: PointerEvent) => {
          if (drawing || !drawable() || (event.pointerType === "mouse" && event.button !== 0)) return
          event.preventDefault()
          const bounds = canvas.getBoundingClientRect()
          rect = { left: bounds.left, top: bounds.top, width: bounds.width || 1, height: bounds.height || 1 }
          pointer = event.pointerId
          canvas.setPointerCapture(pointer)
          const point = pointOf(event)
          drawing = [point]
          tail = point
          context2d.lineCap = "round"
          context2d.lineJoin = "round"
          paintStroke(context2d, [point], box, lineWidth())
        }
        const move = (event: PointerEvent) => {
          if (!drawing || event.pointerId !== pointer) return
          event.preventDefault()
          const events = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : []
          for (const entry of events.length > 0 ? events : [event]) extend(pointOf(entry))
        }
        const end = (event: PointerEvent) => {
          if (!drawing || event.pointerId !== pointer) return
          const stroke = drawing
          drawing = null
          tail = null
          if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer)
          pointer = -1
          if (event.type === "pointercancel") {
            repaint()
            return
          }
          if (!part.api.commitStroke(stroke, rect.width / rect.height, event)) repaint()
        }

        repaint()
        const unsubscribe = part.store.subscribe(repaint)
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(repaint) : undefined
        observer?.observe(canvas)
        canvas.addEventListener("pointerdown", down)
        canvas.addEventListener("pointermove", move)
        canvas.addEventListener("pointerup", end)
        canvas.addEventListener("pointercancel", end)
        return () => {
          unsubscribe()
          observer?.disconnect()
          canvas.removeEventListener("pointerdown", down)
          canvas.removeEventListener("pointermove", move)
          canvas.removeEventListener("pointerup", end)
          canvas.removeEventListener("pointercancel", end)
        }
      },
    }),
  }),
  agent: { actions: ["type", "undo"] },
})

type SignaturePadClearOptions = {
  empty?: boolean
  onClear?: (event?: Event) => boolean
}

/** Clearing the signature, on its own so `data-agent-confirm` asks a person before an agent's `clear`. */
const signaturePadClear = definePrimitive({
  name: "signature-pad-clear",
  options: { empty: "boolean", onClear: "action" },
  state: (options: SignaturePadClearOptions) => ({ empty: options.empty ?? true }),
  sync: (options) => ({ empty: options.empty ?? true }),
  api: (context) => ({
    clear(event?: Event) {
      if (context.store.get().empty) return true
      const onClear = context.options().onClear
      if (!onClear) return unavailable("clear", "isn't available: the pad isn't ready", { event })
      return settled(onClear(event), "clear", { event })
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["clear"] },
})

export { SignatureMode, SignaturePadReason, signaturePad, signaturePadClear }
export type { SignaturePadClearOptions, SignaturePadOptions }
