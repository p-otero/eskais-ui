"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { nowOf, subscribeNow } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"
import { format, type FormatOptions, type Formatter } from "../../i18n/fmt.ts"
import { useLocale } from "../locale.tsx"

const noSubscription = () => () => undefined
const inBrowser = () => true
const onServer = () => false
const unknownMinute = () => undefined
const subscribeMinute = (listener: () => void) => subscribeNow(Granularity.minute, listener)
const currentMinute = () => nowOf(Granularity.minute)

function useMinuteWhile(ticking: boolean) {
  return useSyncExternalStore(
    ticking ? subscribeMinute : noSubscription,
    ticking ? currentMinute : unknownMinute,
    unknownMinute,
  )
}

/**
 * `format` in the nearest `DataLayer`'s or `LocaleProvider`'s language and time zone, the same on the server and in the
 * browser: until the page has hydrated a relative time prints the date, unless given `now`. A render that calls
 * `relative` renders again once a minute on the shared clock; one that never calls it never does.
 */
export function useFormat(options: FormatOptions = {}): Formatter {
  const layer = useLocale()
  const hydrated = useSyncExternalStore(noSubscription, inBrowser, onServer)
  const callsRelative = useRef(false)
  const [ticking, setTicking] = useState(false)
  useMinuteWhile(ticking)
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- after every render, since any render may call `relative` for the first time; it sets state once
  useEffect(() => {
    if (callsRelative.current && !ticking) setTicking(true)
  })
  const code = layer.code
  const timeZone = options.timeZone ?? layer.timeZone
  const currency = options.currency ?? layer.locale.currency
  return useMemo(() => {
    const base = format(code, {
      ...(timeZone === undefined ? {} : { timeZone }),
      ...(currency === undefined ? {} : { currency }),
    })
    return {
      ...base,
      relative(value, relativeOptions = {}) {
        callsRelative.current = true
        if (!hydrated && relativeOptions.now === undefined) return base.date(value)
        return base.relative(value, relativeOptions)
      },
    }
  }, [code, timeZone, currency, hydrated])
}
