"use client"

import { useMemo } from "react"

import { Granularity } from "../../async/constants.ts"
import { format, type FormatOptions, type Formatter } from "../../i18n/fmt.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useNow } from "./use-now.ts"

/**
 * `format` in the `DataLayer`'s language and time zone: `fmt.currency(total, "EUR")`, `fmt.relative(placedAt)`. The
 * server and the browser print the same text: until the page has hydrated a relative time prints the date instead,
 * unless given `now`. After that the component renders again once a minute, on the shared clock, so relative times
 * stay current.
 */
export function useFormat(options: FormatOptions = {}): Formatter {
  const layer = useDataLayer()
  const minute = useNow(Granularity.minute)
  const code = layer.locale ?? layer.i18n?.code ?? "en"
  const timeZone = options.timeZone ?? layer.timeZone
  const currency = options.currency
  return useMemo(() => {
    const base = format(code, {
      ...(timeZone === undefined ? {} : { timeZone }),
      ...(currency === undefined ? {} : { currency }),
    })
    if (minute !== undefined) return base
    return {
      ...base,
      relative: (value, relativeOptions = {}) =>
        relativeOptions.now === undefined ? base.date(value) : base.relative(value, relativeOptions),
    }
  }, [code, timeZone, currency, minute])
}
