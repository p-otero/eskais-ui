"use client"

import { useMemo } from "react"

import { Granularity } from "../../async/constants.ts"
import { format, type FormatOptions, type Formatter } from "../../i18n/fmt.ts"
import { useDataLayer } from "../data-layer.tsx"
import { useNow } from "./use-now.ts"

/**
 * Until the page has hydrated, a relative time prints the date instead, unless given `now`, so server and browser
 * agree. After that the component renders again once a minute, on the shared clock.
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
