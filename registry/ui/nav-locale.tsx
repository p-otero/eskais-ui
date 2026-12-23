"use client"

import { actionLabelsOf, languageLabelsOf } from "@eskais/app-sdk"
import { DecisionKind } from "@eskais/app-sdk"
import { useLocales } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo } from "react"

import { navLocale, type NavLocaleHandle } from "@/components/ui/nav-locale-primitive"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
  type SelectSize,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"

const { Root: LocaleRoot } = createParts(navLocale, { root: "div" })

function nameInItself(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code
    return `${name.charAt(0).toLocaleUpperCase(code)}${name.slice(1)}`
  } catch {
    return code
  }
}

type NavLocaleProps = {
  /** The switcher's accessible name. Default the catalog's `language.label`. */
  label?: string
  /** `sm` by default, to sit in a toolbar or `NavShell`'s `actions`. */
  size?: SelectSize
  className?: string
}

/**
 * The app's languages in a select, each named in itself, under a `LocaleProvider` given `app.locales` or a `DataLayer`
 * given an app with `locales`. Choosing one switches the whole app without a reload and keeps the choice as the app's
 * `localeChoice` says. Agents use its group: `set("es")` (a code or a name) fails with why for a language the app doesn't ship.
 */
function NavLocale({ label, size = "sm", className }: NavLocaleProps) {
  const { current, available, set } = useLocales()
  const words = languageLabelsOf(current)
  const name = label ?? words.label
  const languages = useMemo(
    () => available.map((locale) => ({ value: locale.code, label: nameInItself(locale.code) })),
    [available],
  )
  const find = (language: unknown) => languages.find((entry) => entry.value === language || entry.label === language)

  const handle: NavLocaleHandle = {
    refusal: actionLabelsOf(current).refusal,
    languages: () => languages,
    refuse(language) {
      if (typeof language !== "string") return "give it a language's code"
      return find(language) === undefined ? words.unsupported(language) : undefined
    },
    set(language) {
      const found = find(language)
      if (found) set(found.value)
    },
  }

  return (
    <LocaleRoot handle={handle} aria-label={name} className={cn("flex", className)}>
      <Select
        items={languages}
        value={current.code}
        onValueChange={(value, details) => {
          if (value === null || set(value).kind !== DecisionKind.allowed) details.cancel()
        }}
      >
        <SelectTrigger aria-label={name} size={size} lang={current.code}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {languages.map((language) => (
            <SelectItem key={language.value} value={language.value} label={language.label} lang={language.value}>
              {language.label}
              <SelectItemIndicator />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </LocaleRoot>
  )
}

export { NavLocale }
export type { NavLocaleProps }
