"use client"

import { useFieldControl } from "@ui-sdk/react/field"
import type { StateOf } from "@ui-sdk/core"
import { createParts, usePart, usePrimitive, type PartProps, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { EraserIcon, KeyboardIcon, PenLineIcon, Undo2Icon } from "lucide-react"
import { useMemo, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { formControlAdapters } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import {
  SignatureMode,
  SignaturePadReason,
  signaturePad,
  signaturePadClear,
  type SignaturePadOptions,
} from "@/components/ui/signature-pad-primitive"
import {
  SignatureKind,
  isEmptySignature,
  signatureToPng,
  signatureToSvg,
  signatureToSvgDataUrl,
  type DrawnSignature,
  type SignatureImageOptions,
  type SignaturePoint,
  type SignatureStroke,
  type SignatureValue,
  type TypedSignature,
} from "@/components/ui/signature-pad-strokes"
import { cn } from "@/lib/utils"

const { Root: SignaturePadClearRoot } = createParts(signaturePadClear, { root: "div" })

type SignaturePadLabels = {
  /** Names the pad when no Field label does. */
  pad: string
  /** Names the drawing surface while it's empty. */
  empty: string
  /** Names the drawing surface once strokes are on it. */
  drawn: (strokes: number) => string
  /** Names the drawing surface showing a typed name. */
  typed: (name: string) => string
  /** Names the choice between drawing and typing. */
  method: string
  draw: string
  type: string
  /** Names the field for the typed name. */
  typedName: string
  undo: string
  clear: string
  /** What an agent's approval asks before it clears the pad. */
  confirmClear: string
}

const signaturePadLabels: SignaturePadLabels = {
  pad: "Signature",
  empty: "Signature, empty",
  drawn: (strokes) => `Signature, drawn in ${String(strokes)} ${strokes === 1 ? "stroke" : "strokes"}`,
  typed: (name) => `Signature, typed as ${name}`,
  method: "Signature method",
  draw: "Draw",
  type: "Type",
  typedName: "Type your name",
  undo: "Undo stroke",
  clear: "Clear signature",
  confirmClear: "Clears the signature",
}

type SignaturePadProps = Omit<PartProps<"div">, "children" | "defaultValue" | "onChange"> &
  SignaturePadOptions & {
    labels?: Partial<SignaturePadLabels>
    /** Submitted with a form as the signature's SVG data URL; a Field's `name` by default. */
    name?: string
    /** A form won't submit while the pad is empty. */
    required?: boolean
    /** Shown on the empty pad, like "Sign here". */
    placeholder?: ReactNode
    /** Offers the typed name beside drawing. @defaultValue true */
    typeable?: boolean
  }

function surfaceName(value: SignatureValue | null, labels: SignaturePadLabels) {
  if (!value || isEmptySignature(value)) return labels.empty
  return value.kind === SignatureKind.typed ? labels.typed(value.text) : labels.drawn(value.strokes.length)
}

/**
 * Draw a signature with a mouse, pen or finger, or type it. Inside a `Field`, the label names it and `required`
 * keeps the form from submitting while it's empty; the value is strokes or a typed name, and
 * `signatureToPng`/`signatureToSvg` make an image of it.
 */
function SignaturePad({
  value,
  defaultValue,
  onValueChange,
  mode,
  defaultMode,
  onModeChange,
  disabled: disabledProp,
  readOnly,
  lineWidth,
  fontFamily,
  labels: labelsProp,
  name,
  required,
  placeholder,
  typeable = true,
  className,
  ...props
}: SignaturePadProps) {
  const labels = useMemo(() => ({ ...signaturePadLabels, ...labelsProp }), [labelsProp])
  const field = useFieldControl()
  const disabled = disabledProp ?? field?.disabled ?? false
  const handle = usePrimitive(signaturePad, {
    value,
    defaultValue,
    onValueChange,
    mode,
    defaultMode,
    onModeChange,
    disabled,
    readOnly,
    lineWidth,
    fontFamily,
  })
  const own = { ...props, "aria-label": props["aria-label"] ?? (field ? undefined : labels.pad) }
  const rootProps = field ? field.props(own) : own
  return usePart(
    handle,
    "root",
    {},
    {
      ...rootProps,
      className: cn("flex w-full min-w-0 flex-col gap-items", className),
      children: (state: SignaturePadState) => (
        <SignaturePadBody
          handle={handle}
          state={state}
          labels={labels}
          disabled={disabled}
          readOnly={readOnly === true}
          name={name}
          required={required}
          placeholder={placeholder}
          typeable={typeable}
        />
      ),
    },
    "div",
  )
}

type SignaturePadState = StateOf<typeof signaturePad, "root">

type SignaturePadBodyProps = {
  handle: PrimitiveHandle<typeof signaturePad>
  state: SignaturePadState
  labels: SignaturePadLabels
  disabled: boolean
  readOnly: boolean
  name: string | undefined
  required: boolean | undefined
  placeholder: ReactNode
  typeable: boolean
}

function SignaturePadBody({
  handle,
  state,
  labels,
  disabled,
  readOnly,
  name,
  required,
  placeholder,
  typeable,
}: SignaturePadBodyProps) {
  const { empty, value } = state
  const drawn = value?.kind === SignatureKind.drawn ? value.strokes.length : 0
  const typedText = value?.kind === SignatureKind.typed ? value.text : ""
  const surface = usePart(
    handle,
    "surface",
    {},
    {
      "aria-label": surfaceName(value, labels),
      className:
        "absolute inset-0 block size-full rounded-surface text-foreground data-drawable:cursor-crosshair data-drawable:touch-none",
    },
    "canvas",
  )
  return (
    <>
      {typeable && !readOnly ? (
        <SegmentedControl<SignatureMode>
          aria-label={labels.method}
          value={state.mode}
          disabled={disabled}
          onValueChange={(next, details) => {
            if (next) handle.api.setMode(next, details.event)
          }}
          className="self-start"
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value={SignatureMode.draw}>
            <PenLineIcon />
            {labels.draw}
          </SegmentedControlItem>
          <SegmentedControlItem value={SignatureMode.type}>
            <KeyboardIcon />
            {labels.type}
          </SegmentedControlItem>
        </SegmentedControl>
      ) : null}
      <div
        data-slot="signature-pad-box"
        className="relative aspect-3/1 w-full min-w-0 rounded-surface border border-dashed border-input-strong bg-field/(--glass-opacity)"
      >
        {surface}
        {empty && placeholder !== undefined ? (
          <span
            aria-hidden="true"
            data-slot="signature-pad-placeholder"
            className="pointer-events-none absolute inset-x-inset-surface bottom-1/4 truncate pb-inline text-center text-body-sm text-muted-foreground"
          >
            {placeholder}
          </span>
        ) : null}
        <span
          aria-hidden="true"
          data-slot="signature-pad-baseline"
          className="pointer-events-none absolute inset-x-inset-surface bottom-1/4 border-b border-input"
        />
      </div>
      {!readOnly && (
        <div data-slot="signature-pad-actions" className="flex items-center justify-end gap-items">
          {typeable && state.mode === SignatureMode.type ? (
            <Input
              aria-label={labels.typedName}
              value={typedText}
              disabled={disabled}
              autoComplete="name"
              onValueChange={(text, details) => {
                handle.api.setText(text, details.event)
              }}
              className="min-w-0 flex-1"
            />
          ) : (
            <Button
              variant="outline"
              size="icon"
              aria-label={labels.undo}
              disabled={disabled || drawn === 0}
              onClick={(event) => {
                handle.api.undo(event.nativeEvent)
              }}
            >
              <Undo2Icon />
            </Button>
          )}
          <SignaturePadClearRoot
            empty={empty}
            onClear={(event) => handle.api.clear(event)}
            aria-label={labels.clear}
            data-agent-confirm={labels.confirmClear}
            data-slot="signature-pad-clear"
            className="contents"
          >
            <Button
              variant="outline"
              size="icon"
              aria-label={labels.clear}
              data-agent-hidden=""
              disabled={disabled || empty}
              onClick={(event) => {
                handle.api.clear(event.nativeEvent)
              }}
            >
              <EraserIcon />
            </Button>
          </SignaturePadClearRoot>
        </div>
      )}
      {/* oxlint-disable-next-line eskais/no-bare-interactive -- the Field reads validity from a native input: hidden, out of the tab order, never operated */}
      <input
        type="text"
        tabIndex={-1}
        aria-hidden="true"
        data-slot="signature-pad-value"
        className="sr-only"
        name={name}
        required={required}
        disabled={disabled}
        value={value && !empty ? signatureToSvgDataUrl(value) : ""}
        onChange={() => {}}
      />
    </>
  )
}

formControlAdapters.set(SignaturePad, {
  value: "value",
  change: "onValueChange",
  toControl: (value) => value ?? null,
})

export { SignaturePad, SignaturePadClearRoot, SignaturePadReason, SignatureMode, signaturePadLabels }
export type { SignaturePadLabels, SignaturePadProps }
export { SignatureKind, isEmptySignature, signatureToPng, signatureToSvg, signatureToSvgDataUrl }
export type { DrawnSignature, SignatureImageOptions, SignaturePoint, SignatureStroke, SignatureValue, TypedSignature }
