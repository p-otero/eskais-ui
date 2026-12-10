import { usePreference } from "@ui-sdk/react/preferences"

import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { cn } from "@/lib/utils"

import { appearance } from "../appearance"

const Scheme = { light: "light", dark: "dark" } as const
const Radius = { none: "none", md: "md", full: "full" } as const
const Density = { default: "default", compact: "compact" } as const
const Style = { plain: "default", glass: "glass" } as const

type Scheme = (typeof Scheme)[keyof typeof Scheme]
type Radius = (typeof Radius)[keyof typeof Radius]
type Density = (typeof Density)[keyof typeof Density]
type Style = (typeof Style)[keyof typeof Style]

type Option<T extends string> = { value: T; label: string }

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const optionsOf = <T extends string>(values: Record<string, T>): Option<T>[] =>
  Object.entries(values).map(([label, value]) => ({ value, label: capitalize(label) }))

function Axis<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Option<T>[]

  onChange: (next: T) => void
}) {
  return (
    <SegmentedControl<T>
      aria-label={label}
      value={options.find((option) => option.value === value)?.value ?? null}
      onValueChange={(next) => next && onChange(next)}
      className="w-fit"
    >
      <SegmentedControlIndicator />
      {options.map((option) => (
        <SegmentedControlItem key={option.value} value={option.value}>
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}

function AppearanceBar({ className }: { className?: string }) {
  const scheme = usePreference(appearance.colorScheme).resolved
  const radius = usePreference(appearance.radius).value
  const density = usePreference(appearance.density).value
  const theme = usePreference(appearance.theme).value
  return (
    <fieldset
      data-slot="appearance-bar"
      className={cn("flex flex-wrap items-center gap-x-group gap-y-items", className)}
    >
      <legend className="sr-only">Appearance</legend>
      <span aria-hidden="true" className="text-meta tracking-meta text-muted-foreground uppercase">
        Appearance
      </span>
      <Axis<Scheme>
        label="Colour scheme"
        value={scheme}
        options={optionsOf(Scheme)}
        onChange={(next) => appearance.colorScheme.set(next)}
      />
      <Axis<Radius>
        label="Radius"
        value={radius}
        options={optionsOf(Radius)}
        onChange={(next) => appearance.radius.set(next)}
      />
      <Axis<Density>
        label="Density"
        value={density}
        options={optionsOf(Density)}
        onChange={(next) => appearance.density.set(next)}
      />
      <Axis<Style>
        label="Style"
        value={theme === Style.glass ? Style.glass : Style.plain}
        options={optionsOf(Style)}
        onChange={(next) => appearance.theme.set(next)}
      />
    </fieldset>
  )
}

export { AppearanceBar }
