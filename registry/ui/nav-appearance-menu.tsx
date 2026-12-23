"use client"

import {
  AppearanceColorScheme,
  type AppearanceChoiceLists,
  type AppearanceChoices,
  type AppearanceSettings,
  type AppearanceValues,
} from "@eskais/app-sdk/appearance"
import { AppearanceField } from "@eskais/app-sdk/blocks"
import { useAppearance } from "@eskais/app-sdk/settings/react"
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { useId, useState, type ReactNode } from "react"

import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { isOneOf } from "@/lib/narrow"
import { DecisionKind } from "@eskais/app-sdk"

/** One field of the menu: its name and the words of the values it offers, in order. */
type NavAppearanceMenuField<Value extends string> = {
  label: string
  options: Partial<Record<Value, string>>
}

type NavAppearanceMenuFields<Theme extends string, Palette extends string> = {
  [Field in AppearanceField]?: NavAppearanceMenuField<AppearanceValues<Theme, Palette>[Field]>
}

type NavAppearanceMenuProps<Theme extends string, Palette extends string> = {
  appearance: AppearanceSettings<Theme, Palette>
  /** The button's name and tooltip, and the popover's title. */
  label: string
  /** The fields the menu shows, in the look's order (colours, theme, palette, density, corners), and their words. */
  fields: NavAppearanceMenuFields<Theme, Palette>
  /** The button's icon. By default a monitor, sun or moon for the colour scheme in effect. */
  icon?: ReactNode
  className?: string
}

const fieldOrder: readonly AppearanceField[] = [
  AppearanceField.colorScheme,
  AppearanceField.theme,
  AppearanceField.palette,
  AppearanceField.density,
  AppearanceField.radius,
]

const schemeIcons = {
  [AppearanceColorScheme.system]: MonitorIcon,
  [AppearanceColorScheme.light]: SunIcon,
  [AppearanceColorScheme.dark]: MoonIcon,
} as const

function patchOf<Theme extends string, Palette extends string>(
  choices: AppearanceChoiceLists<Theme, Palette>,
  field: AppearanceField,
  raw: string,
): Partial<AppearanceChoices<Theme, Palette>> | undefined {
  const offered = <Value extends string>(list: readonly Value[]) => list.find((value) => value === raw)
  switch (field) {
    case AppearanceField.colorScheme: {
      const colorScheme = offered(choices.colorScheme)
      return colorScheme === undefined ? undefined : { colorScheme }
    }
    case AppearanceField.theme: {
      const theme = offered(choices.theme)
      return theme === undefined ? undefined : { theme }
    }
    case AppearanceField.palette: {
      const palette = offered(choices.palette)
      return palette === undefined ? undefined : { palette }
    }
    case AppearanceField.density: {
      const density = offered(choices.density)
      return density === undefined ? undefined : { density }
    }
    case AppearanceField.radius: {
      const radius = offered(choices.radius)
      return radius === undefined ? undefined : { radius }
    }
  }
}

function MenuField<Theme extends string, Palette extends string>({
  appearance,
  field,
  words,
  value,
  onRefused,
}: {
  appearance: AppearanceSettings<Theme, Palette>
  field: AppearanceField
  words: NavAppearanceMenuField<string>
  value: string
  onRefused: (reason: string | undefined) => void
}) {
  const labelId = useId()
  const offered: readonly string[] = appearance.choices[field]
  const options = Object.entries(words.options).flatMap(([option, text]) =>
    isOneOf(offered, option) && text !== undefined ? [{ option, text }] : [],
  )
  const level = appearance.user ?? appearance.organization
  return (
    <div data-slot="nav-appearance-menu-field" className="flex flex-col gap-inline">
      <span id={labelId} className="text-body-sm font-medium text-muted-foreground">
        {words.label}
      </span>
      <SegmentedControl
        aria-labelledby={labelId}
        value={value}
        onValueChange={(next) => {
          const patch = next === null ? undefined : patchOf(appearance.choices, field, next)
          if (!patch || !level) return
          void level.set(patch).then((allowed) => {
            onRefused(allowed.kind === DecisionKind.allowed ? undefined : allowed.reason)
          })
        }}
        className="w-full"
      >
        <SegmentedControlIndicator />
        {options.map(({ option, text }) => (
          <SegmentedControlItem key={option} value={option} className="flex-1">
            {text}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  )
}

/**
 * A button that opens the look's fields as segmented controls, each applied and kept as soon as it changes: no form,
 * no Save, and no `DataLayer`. Words come as props. Pair it with `NavAppearanceProvider`, which keeps `<html>` set to
 * the look. A change the store refuses stays unapplied, with the reason under the fields.
 */
function NavAppearanceMenu<Theme extends string, Palette extends string>({
  appearance,
  label,
  fields,
  icon,
  className,
}: NavAppearanceMenuProps<Theme, Palette>) {
  const values = useAppearance(appearance)
  const [refusal, setRefusal] = useState<string | undefined>(undefined)
  const SchemeIcon = schemeIcons[values.colorScheme]
  const shown = fieldOrder.flatMap((field) => {
    const words = fields[field]
    return words ? [{ field, words }] : []
  })
  return (
    <Popover>
      <PopoverTrigger variant="ghost" size="icon" aria-label={label} className={className}>
        {icon ?? <SchemeIcon />}
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <PopoverTitle className="text-title-sm">{label}</PopoverTitle>
        {shown.map(({ field, words }) => (
          <MenuField
            key={field}
            appearance={appearance}
            field={field}
            words={words}
            value={values[field]}
            onRefused={setRefusal}
          />
        ))}
        {refusal !== undefined && (
          <p role="alert" className="text-body-sm text-destructive">
            {refusal}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

export { NavAppearanceMenu }
export type { NavAppearanceMenuField, NavAppearanceMenuFields, NavAppearanceMenuProps }
