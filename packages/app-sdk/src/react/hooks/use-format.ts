"use client"

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { nowOf, subscribeNow } from "../../async/clock.ts"
import { Granularity } from "../../async/constants.ts"
import { format, type FormatOptions, type Formatter } from "../../i18n/fmt.ts"
import { useDataLayer } from "../data-layer.tsx"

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
 * `format` in the `DataLayer`'s language and time zone: `fmt.currency(total, "EUR")`, `fmt.relative(placedAt)`. The
 * server and the browser print the same text: until the page has hydrated a relative time prints the date instead,
 * unless given `now`. A component whose render calls `relative` renders again once a minute on the shared clock, so
 * its relative times stay current; one that never calls it never re-renders for the clock.
 */
export function useFormat(options: FormatOptions = {}): Formatter {
  const layer = useDataLayer()
  const hydrated = useSyncExternalStore(noSubscription, inBrowser, onServer)
  const callsRelative = useRef(false)
  const [ticking, setTicking] = useState(false)
  useMinuteWhile(ticking)
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- after every render, since any render may call `relative` for the first time; it sets state once
  useEffect(() => {
    if (callsRelative.current && !ticking) setTicking(true)
  })
  const code = layer.locale ?? layer.i18n?.code ?? "en"
  const timeZone = options.timeZone ?? layer.timeZone
  const currency = options.currency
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
