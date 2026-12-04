"use client"

import { useMemo, useSyncExternalStore } from "react"

import { format, type FormatOptions, type Formatter } from "../../i18n/fmt.ts"
import { useDataLayer } from "../data-layer.tsx"

const noSubscription = () => () => undefined
const inBrowser = () => true
const onServer = () => false

function useHydrated() {
  return useSyncExternalStore(noSubscription, inBrowser, onServer)
}

/**
 * `format` in the `DataLayer`'s language and time zone: `fmt.currency(total, "EUR")`, `fmt.relative(placedAt)`. The
 * server and the browser print the same text. A relative time depends on when it renders, so until the page has
 * hydrated it prints the date instead, unless given `now`, and the words follow after.
 */
export function useFormat(options: FormatOptions = {}): Formatter {
  const layer = useDataLayer()
  const hydrated = useHydrated()
  const code = layer.locale ?? layer.i18n?.code ?? "en"
  const timeZone = options.timeZone ?? layer.timeZone
  const currency = options.currency
  return useMemo(() => {
    const base = format(code, {
      ...(timeZone === undefined ? {} : { timeZone }),
      ...(currency === undefined ? {} : { currency }),
    })
    if (hydrated) return base
    return {
      ...base,
      relative: (value, relativeOptions = {}) =>
        relativeOptions.now === undefined ? base.date(value) : base.relative(value, relativeOptions),
    }
  }, [code, timeZone, currency, hydrated])
}
