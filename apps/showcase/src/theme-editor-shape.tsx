import { usePreference } from "@ui-sdk/react/preferences"

import type { AppearanceState, Density, Radius } from "@/components/ui/appearance"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"

import { SideScroll } from "./side-scroll"
import { LEFT_OFF } from "./appearance-values"

const densityOptions: { value: Density; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "compact", label: "Compact" },
]

const radiusOptions: { value: Exclude<Radius, typeof LEFT_OFF>; label: string }[] = [
  { value: "none", label: "None" },
  { value: "sm", label: "Small" },
  { value: "md", label: "Medium" },
  { value: "lg", label: "Large" },
  { value: "full", label: "Full" },
]

function ShapeControls({
  appearance,
  onRadiusPick,
}: {
  appearance: Pick<AppearanceState, "density" | "radius">
  /** Runs on every press of a radius, the checked one too, which changes nothing but still counts as a choice. */
  onRadiusPick?: (radius: Radius) => void
}) {
  const density = usePreference(appearance.density).value
  const radius = usePreference(appearance.radius).value
  return (
    <>
      <Field>
        <FieldLabel>Density</FieldLabel>
        <SegmentedControl<Density> value={density} onValueChange={(next) => next && appearance.density.set(next)}>
          <SegmentedControlIndicator />
          {densityOptions.map((option) => (
            <SegmentedControlItem key={option.value} value={option.value}>
              {option.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <FieldDescription>Compact tightens controls, spacing and type; the radius stays yours.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Corner radius</FieldLabel>
        <SideScroll>
          <SegmentedControl<Radius>
            value={radius === LEFT_OFF ? "lg" : radius}
            onValueChange={(next) => next && appearance.radius.set(next)}
          >
            <SegmentedControlIndicator />
            {radiusOptions.map((option) => (
              <SegmentedControlItem
                key={option.value}
                value={option.value}
                onClick={() => onRadiusPick?.(option.value)}
              >
                {option.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </SideScroll>
      </Field>
    </>
  )
}

export { ShapeControls }
