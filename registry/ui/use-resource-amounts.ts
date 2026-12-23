"use client"

import { amountsIn, fromMinorUnits, toMinorUnits } from "@eskais/app-sdk/blocks"
import { type AmountField } from "@eskais/app-sdk"
import { useEffect, useEffectEvent, useRef } from "react"

import { useFormInstance } from "@/components/ui/form"

const CHANGE_EVENT = "change"

const asksRecord = (field: AmountField): boolean =>
  (field.minorUnits === true && typeof field.currency === "function") || (field.fields?.some(asksRecord) ?? false)

/**
 * Keeps what a person reads when they change the currency an amount is in: 12.34 typed in euros stays 12.34 in
 * dinars, stored as 12340 instead of 1234. An amount in minor units with one currency needs nothing. `related` holds
 * the records other than this one that say a currency: when they change, so may it.
 */
function useKeptAmounts(fields: readonly AmountField[], record: unknown, related?: unknown) {
  const form = useFormInstance()
  const asking = fields.filter(asksRecord)
  const enabled = asking.length > 0
  const currencies = useRef(new Map<string, string | undefined>())
  const settle = useEffectEvent((changed: string | undefined) => {
    const before = currencies.current
    const found = amountsIn(asking, form.getValues(), record).map((amount) => ({
      ...amount,
      name: amount.path.join("."),
    }))
    currencies.current = new Map(found.map(({ name, currency }) => [name, currency]))
    if (changed === undefined) return
    for (const { name, value, currency } of found) {
      if (name === changed || typeof value !== "number" || !before.has(name)) continue
      const kept = toMinorUnits(fromMinorUnits(value, before.get(name)), currency)
      if (kept !== value) form.setValue(name, kept, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })
    }
  })
  useEffect(() => {
    if (!enabled) return undefined
    settle(undefined)
    const subscription = form.watch((_values, { name, type }) => {
      settle(type === CHANGE_EVENT ? name : undefined)
    })
    return () => {
      subscription.unsubscribe()
    }
  }, [enabled, form])
  const settled = useRef(related)
  useEffect(() => {
    if (settled.current === related) return
    settled.current = related
    settle("")
  }, [related])
}

export { useKeptAmounts }
