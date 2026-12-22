"use client"

import type { ChangeDetails } from "@ui-sdk/core"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

/** A body the engine can rebuild the model with, like masculine or feminine. */
type ModelViewerBody = { value: string; label: string }

type ModelViewerBodyProps = {
  /** Bodies the engine can rebuild the model with, picked beside the other controls: pass the new GLB as `model`. */
  bodies?: readonly ModelViewerBody[]
  /** The chosen one of `bodies`. */
  selectedBody?: string
  onBodyChange?: (body: string, details: ChangeDetails) => void
}

/** One choice of a few, like a style or a body; nothing without options or a callback. */
function ModelViewerOptionPicker({
  label,
  options,
  selected,
  onChange,
  className = "max-w-full",
  itemClassName = "px-inset-item",
}: {
  label: string
  options?: readonly { value: string; label: string }[]
  selected?: string
  onChange?: (value: string, details: ChangeDetails) => void
  className?: string
  itemClassName?: string
}) {
  if (!options || options.length === 0 || !onChange) return null
  return (
    <SegmentedControl
      aria-label={label}
      value={selected}
      onValueChange={(next, details) => {
        if (next) onChange(next, details)
        else details.cancel()
      }}
      className={className}
    >
      <SegmentedControlIndicator />
      {options.map((option) => (
        <SegmentedControlItem key={option.value} value={option.value} className={itemClassName}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

export { ModelViewerOptionPicker }
export type { ModelViewerBody, ModelViewerBodyProps }
