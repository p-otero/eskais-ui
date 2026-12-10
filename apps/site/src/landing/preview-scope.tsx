import { usePreference } from "@ui-sdk/react/preferences"
import { RotateCcwIcon } from "lucide-react"
import { createContext, use, useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Switch } from "@/components/ui/switch"
import { isOneOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

import { appearance, palettes, type Palette } from "../appearance"

const styles = ["default", "glass"] as const
const densities = ["default", "compact"] as const
const radii = ["none", "sm", "md", "lg", "full"] as const

type Style = (typeof styles)[number]
type Density = (typeof densities)[number]
type Radius = (typeof radii)[number]

type Choice = {
  style: Style
  palette?: Palette
  density?: Density
  radius?: Radius
}

const initial: Choice = { style: "default" }

const PreviewContext = createContext<{
  choice: Choice
  choose: (next: Partial<Choice>) => void
  reset: () => void
}>({
  choice: initial,
  choose: () => undefined,
  reset: () => undefined,
})

function PreviewProvider({ children }: { children: ReactNode }) {
  const [choice, setChoice] = useState(initial)
  const value = useMemo(
    () => ({
      choice,
      choose: (next: Partial<Choice>) => setChoice((current) => ({ ...current, ...next })),
      reset: () => setChoice(initial),
    }),
    [choice],
  )
  return <PreviewContext value={value}>{children}</PreviewContext>
}

function PreviewScope({ className, ...props }: ComponentProps<"div">) {
  const { choice } = use(PreviewContext)
  return (
    <div
      data-slot="preview-scope"
      data-theme={choice.style === "glass" ? "glass" : undefined}
      data-palette={choice.palette}
      data-density={choice.density}
      data-radius={choice.radius}
      className={cn("min-w-0 text-foreground", className)}
      {...props}
    />
  )
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const segmentClassName = "w-fit"

function PreviewSwitcher({ className }: { className?: string }) {
  const { choice, choose, reset } = use(PreviewContext)
  const pagePalette = usePreference(appearance.palette).value
  const pageDensity = usePreference(appearance.density).value
  const pageRadius = usePreference(appearance.radius).value
  const dark = usePreference(appearance.colorScheme).resolved === "dark"
  const radius = choice.radius ?? (isOneOf(radii, pageRadius) ? pageRadius : "lg")
  const changed = choice !== initial
  return (
    <fieldset
      className={cn(
        "flex flex-wrap items-end gap-x-section gap-y-group rounded-surface border bg-card p-inset-surface shadow-surface",
        className,
      )}
    >
      <legend className="sr-only">Preview appearance</legend>
      <Field>
        <FieldLabel>Style</FieldLabel>
        <SegmentedControl<Style>
          value={choice.style}
          onValueChange={(next) => next && choose({ style: next })}
          className={segmentClassName}
        >
          <SegmentedControlIndicator />
          {styles.map((name) => (
            <SegmentedControlItem key={name} value={name}>
              {capitalize(name)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
      <Field>
        <FieldLabel>Density</FieldLabel>
        <SegmentedControl<Density>
          value={choice.density ?? pageDensity}
          onValueChange={(next) => next && choose({ density: next })}
          className={segmentClassName}
        >
          <SegmentedControlIndicator />
          {densities.map((name) => (
            <SegmentedControlItem key={name} value={name}>
              {capitalize(name)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
      <Field>
        <FieldLabel>Radius</FieldLabel>
        <SegmentedControl<Radius>
          value={radius}
          onValueChange={(next) => next && choose({ radius: next })}
          className={segmentClassName}
        >
          <SegmentedControlIndicator />
          {radii.map((name) => (
            <SegmentedControlItem key={name} value={name}>
              {capitalize(name)}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
      <Field>
        <FieldLabel>Palette</FieldLabel>
        <RadioGroup<Palette>
          value={choice.palette ?? pagePalette}
          onValueChange={(next) => isOneOf(palettes, next) && choose({ palette: next })}
          className="flex min-h-control flex-row flex-wrap items-center gap-x-group gap-y-items"
        >
          {palettes.map((name) => (
            <Label key={name}>
              <Radio value={name}>
                <RadioIndicator />
              </Radio>
              <span data-palette={name} className="flex items-center gap-inline">
                <span className="size-3 rounded-full bg-primary ring-1 ring-border" aria-hidden="true" />
                {capitalize(name)}
              </span>
            </Label>
          ))}
        </RadioGroup>
      </Field>
      <Field className="min-h-control">
        <Switch checked={dark} onCheckedChange={(next) => appearance.colorScheme.set(next ? "dark" : "light")} />
        <FieldLabel>Dark mode</FieldLabel>
      </Field>
      <Button variant="ghost" disabled={!changed} onClick={reset} className="ms-auto">
        <RotateCcwIcon />
        Reset
      </Button>
    </fieldset>
  )
}

export { PreviewProvider, PreviewScope, PreviewSwitcher }
