import { MoneyUnits } from "../field/field-constants.ts"
import { valueAt } from "../services/memory-query.ts"
import type { MoneyDef } from "./amount.ts"

/** How the app keeps money. */
export type AppMoney = {
  /** An ISO 4217 code. */
  readonly currency: string
  readonly units: MoneyUnits
}

let said: AppMoney | undefined

/** `defineApp({ money })` says it here; an app defined without it leaves what another said. */
export function setAppMoney(money: AppMoney | undefined): void {
  if (money !== undefined) said = money
}

export function appMoney(): AppMoney | undefined {
  return said
}

/** What a money field says over the app's. */
export type MoneySaid = {
  readonly currency?: string | undefined
  readonly currencyField?: string | undefined
  readonly units?: MoneyUnits | undefined
}

function unsaid(name: string, missing: string): never {
  throw new TypeError(
    `"${name}" is money, and nothing says its ${missing}. Say it once for the app, defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } }), or on the field, money({ currency: "EUR", units: MoneyUnits.minor }).`,
  )
}

/** Whether a money field holds whole minor units; `name` is what the mistake calls a field nothing says it of. */
export function inMinorUnits(money: MoneySaid, name: string): boolean {
  return (money.units ?? said?.units ?? unsaid(name, "units")) === MoneyUnits.minor
}

// Spec: an ISO 4217 code; an audit's redacted value or a word isn't one.
const isCode = (value: unknown): value is string => typeof value === "string" && /^[a-z]{3}$/iu.test(value)

function currencyOfField({ currency, currencyField }: MoneySaid, name: string): NonNullable<MoneyDef["currency"]> {
  if (currencyField === undefined) return currency ?? said?.currency ?? unsaid(name, "currency")
  return (row, record) => {
    const own = valueAt(row, currencyField) ?? valueAt(record, currencyField)
    if (isCode(own)) return own
    // Spec: the field's own `currency` is for a record that has none; a related record that isn't here says nothing.
    return own === undefined && currencyField.includes(".") ? undefined : currency
  }
}

/**
 * `target` with the currency and the units of a money field. They're read when they're asked for: a resource's module
 * loads before the app that says them.
 */
export function withMoney<Target extends object>(
  target: Target,
  money: MoneySaid,
  name: string,
): Target & MoneyDef & Pick<MoneySaid, "currencyField"> {
  return Object.defineProperties(target, {
    currencyField: { enumerable: true, configurable: true, value: money.currencyField },
    currency: { enumerable: true, configurable: true, get: () => currencyOfField(money, name) },
    minorUnits: { enumerable: true, configurable: true, get: () => inMinorUnits(money, name) },
  })
}
