import { usePreference } from "@ui-sdk/react/preferences"
import { RotateCcwIcon } from "lucide-react"
import { createContext, use, useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Switch } from "@/components/ui/switch"
import { isOneOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

import { appearance, DARK_SCHEME, palettes, type Palette } from "../appearance"

const GLASS = "glass"
const styles = ["default", GLASS] as const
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

function PreviewScope({ backdrop = false, className, ...props }: ComponentProps<"div"> & { backdrop?: boolean }) {
  const { choice } = use(PreviewContext)
  const glass = choice.style === GLASS
  return (
    <div
      data-slot="preview-scope"
      data-theme={glass ? "glass" : undefined}
      data-palette={choice.palette}
      data-density={choice.density}
      data-radius={choice.radius}
      data-backdrop={backdrop && glass ? "" : undefined}
      className={cn("min-w-0 text-foreground", className)}
      {...props}
    />
  )
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const fieldClassName = "shrink-0 flex-row items-center gap-inline"
const labelClassName = "text-meta tracking-meta text-muted-foreground uppercase"
const segmentsClassName = "h-control-sm"
const segmentClassName = "px-inset-chip text-body-sm"

function PreviewSwitcher({ className }: { className?: string }) {
  const { choice, choose, reset } = use(PreviewContext)
  const pagePalette = usePreference(appearance.palette).value
  const pageDensity = usePreference(appearance.density).value
  const pageRadius = usePreference(appearance.radius).value
  const scheme = usePreference(appearance.colorScheme)
  const dark = scheme.resolved === DARK_SCHEME
  const radius = choice.radius ?? (isOneOf(radii, pageRadius) ? pageRadius : "lg")
  const changed = choice !== initial || scheme.value !== appearance.colorScheme.defaultValue
  return (
    <fieldset data-slot="preview-switcher" data-density="compact" className={cn("min-w-0", className)}>
      <legend className="sr-only">Preview appearance</legend>
      <ScrollArea>
        <ScrollAreaViewport className="flex items-center gap-group py-items whitespace-nowrap">
          <Field className={fieldClassName}>
            <FieldLabel className={labelClassName}>Style</FieldLabel>
            <SegmentedControl<Style>
              className={segmentsClassName}
              value={choice.style}
              onValueChange={(next) => next && choose({ style: next })}
            >
              <SegmentedControlIndicator />
              {styles.map((name) => (
                <SegmentedControlItem key={name} value={name} className={segmentClassName}>
                  {capitalize(name)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </Field>
          <Field className={fieldClassName}>
            <FieldLabel className={labelClassName}>Density</FieldLabel>
            <SegmentedControl<Density>
              className={segmentsClassName}
              value={choice.density ?? pageDensity}
              onValueChange={(next) => next && choose({ density: next })}
            >
              <SegmentedControlIndicator />
              {densities.map((name) => (
                <SegmentedControlItem key={name} value={name} className={segmentClassName}>
                  {capitalize(name)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </Field>
          <Field className={fieldClassName}>
            <FieldLabel className={labelClassName}>Radius</FieldLabel>
            <SegmentedControl<Radius>
              className={segmentsClassName}
              value={radius}
              onValueChange={(next) => next && choose({ radius: next })}
            >
              <SegmentedControlIndicator />
              {radii.map((name) => (
                <SegmentedControlItem key={name} value={name} className={segmentClassName}>
                  {capitalize(name)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </Field>
          <Field className={fieldClassName}>
            <FieldLabel className={labelClassName}>Palette</FieldLabel>
            <SegmentedControl<Palette>
              className={segmentsClassName}
              value={choice.palette ?? pagePalette}
              onValueChange={(next) => next && choose({ palette: next })}
            >
              <SegmentedControlIndicator />
              {palettes.map((name) => (
                <SegmentedControlItem key={name} value={name} className={segmentClassName}>
                  <span
                    data-palette={name}
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full bg-primary ring-1 ring-border in-data-checked:ring-primary-foreground"
                  />
                  {capitalize(name)}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </Field>
          <Field className={fieldClassName}>
            <Switch checked={dark} onCheckedChange={(next) => appearance.colorScheme.set(next ? "dark" : "light")} />
            <FieldLabel className={labelClassName}>Dark</FieldLabel>
          </Field>
          <Button
            variant="ghost"
            size="sm"
            disabled={!changed}
            onClick={() => {
              reset()
              appearance.colorScheme.set(appearance.colorScheme.defaultValue)
            }}
            className="ms-auto shrink-0"
          >
            <RotateCcwIcon />
            Reset
          </Button>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      </ScrollArea>
    </fieldset>
  )
}

export { PreviewProvider, PreviewScope, PreviewSwitcher }
