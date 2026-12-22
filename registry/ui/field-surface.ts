import { createContext, useContext } from "react"

// Perf: what a text control needs from its Field, apart from the Field parts, so a control that loads first (Input in
// NavDialogs) doesn't bring the parts a lazy form loads later.
/** `top` above the control, `in` inside it (floating up once there's a value), `on` on its border. */
const FieldLabelPlacement = { top: "top", in: "in", on: "on" } as const
type FieldLabelPlacement = (typeof FieldLabelPlacement)[keyof typeof FieldLabelPlacement]

const FieldLabelPlacementContext = createContext<FieldLabelPlacement>("top")

/** A default for the Fields inside. A Field's own placement wins; one outside the floating layout keeps `top`. */
const FieldLabelPlacementDefault = createContext<FieldLabelPlacement | undefined>(undefined)

function useFieldLabelPlacement() {
  return useContext(FieldLabelPlacementContext)
}

/** The only controls a Form's default placement reaches. Each control's module adds itself. */
const floatingLabelControls = new WeakSet<object>()

type FormControlAdapter = {
  value: string
  change: string
  toControl?: (value: unknown) => unknown
  fromControl?: (value: unknown) => unknown
  /** Chains the field's `onBlur`, so a form that validates on blur sees the control lose focus. */
  blur?: boolean
}

/** The border, fill and states every text control's box shares. Focused, the border takes the ring's colour, so the two read as one edge. */
const fieldSurfaceClassName =
  "border border-input bg-field/(--glass-opacity) shadow-control transition-colors hover:border-input-strong/50 not-aria-invalid:focus-visible:border-ring not-has-aria-invalid:has-focus-visible:border-ring aria-invalid:border-destructive data-disabled:cursor-not-allowed data-disabled:opacity-50"

/** How FormField binds each control, by component; a control missing from it binds `value`/`onValueChange` as is. */
const formControlAdapters = new Map<unknown, FormControlAdapter>()

/** `" "` when unset in an `in` Field: the label floats on `:placeholder-shown`. */
function useFloatingPlaceholder(placeholder: string | undefined) {
  const placement = useFieldLabelPlacement()
  return placeholder ?? (placement === FieldLabelPlacement.in ? " " : undefined)
}

export {
  FieldLabelPlacement,
  FieldLabelPlacementContext,
  FieldLabelPlacementDefault,
  fieldSurfaceClassName,
  floatingLabelControls,
  formControlAdapters,
  useFieldLabelPlacement,
  useFloatingPlaceholder,
}
export type { FormControlAdapter }
