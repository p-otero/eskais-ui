# Languages and formatting

The language is the app's: define its languages once with `defineLocales`, give them to the `LocaleProvider` or the `DataLayer`, and never pass a locale to a method or a hook. Every visible string comes from a catalog. The package ships `@eskais/app-sdk/locales/en.json`, `es.json`, `fr.json`, `de.json` and `pt.json` (European Portuguese: give it the code `pt-PT` for Portugal's date formats), ICU MessageFormat catalogs of every generic text (buttons, empty states, errors, schema issues). German words a resource's name with `{One}` and `{Other}` and has a neuter (`Gender.neuter`). The French, German and Portuguese catalogs are beta: no native speaker has reviewed them yet, so their wording may change; their keys are stable. English and Spanish aren't beta. Your catalog goes over it, key by key.

## Your catalog

A resource's key and field names are its message keys, under `resources.<key>`:

| Key                          | Names                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `one`, `other`, `gender`     | the resource ("Customer", "Customers"), and the gender messages agree with            |
| `create`                     | the New button, when "New {one}" doesn't fit                                          |
| `fields.<field>`             | a column, field and filter, when the shared `fields.<field>` doesn't fit              |
| `descriptions.<field>`       | a field's help                                                                        |
| `values.<field>.<value>`     | an enum value in pills, badges, radios and filters                                    |
| `actions.<id>`               | the action `<key>.<id>` (`orders.markPaid` reads `resources.orders.actions.markPaid`) |
| `did.<action>`               | what that action did, after the person's name in the record's history ("approved it") |
| `steps.<step>`               | the stage it was done in ("Finance")                                                  |
| `tabs.<id>`, `sections.<id>` | the record page's own tabs and sections                                               |

Everything else is a key of yours, used with `msg("key", values)` wherever a `define…` takes a text: labels, confirmations, toasts, refusal reasons, nav groups, scopes and presets.

### Reuse the shipped words

Before adding a key, look for it in the shipped catalog. Never create a key for a word it has: `dog.save`, `orders.fields.name` and `dialogs.cancel` are each one more word for a translator to keep in step, and they drift.

| For                                          | Use                                                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An action or answer                          | `std`: `msg(std.save)`, `t(std.cancel)`, `std.edit`, `std.remove`, `std.open`, `std.close`, `std.back`, `std.next`, `std.retry`, `std.confirm`, `std.yes`… |
| A field most resources have                  | nothing: a resource's `name`, `email`, `status`, `createdAt`, `updatedAt`, `country`… fall back to the shared `fields.<field>` (`stdField`)                |
| The same field in several resources of yours | one top-level `fields.<field>` (`fields: { sku: "SKU" }`), not one per resource                                                                            |
| A state that reads differently from its verb | `stdState`: `stdState.open` is "Abierto" where `std.open` is "Abrir"                                                                                       |
| The same short text in two screens           | one key, used from both                                                                                                                                    |

A field's label is `resources.<key>.fields.<field>`, then the schema's title, then `fields.<field>`, then the key: set the resource's own only where the word differs ("Joined" for a customer's `createdAt`).

```ts
// admin/messages.ts
export const enMessages = {
  resources: {
    customers: {
      one: "Customer",
      other: "Customers",
      fields: { taxId: "Tax ID", createdAt: "Joined" },
      values: { status: { active: "Active", blocked: "Blocked" } },
      actions: { block: "Block" },
    },
    orders: {
      one: "Order",
      other: "Orders",
      fields: { number: "Number", placedAt: "Placed" },
      values: { status: { pending: "Pending", paid: "Paid", shipped: "Shipped", cancelled: "Cancelled" } },
      actions: { markPaid: "Mark paid", cancel: "Cancel order" },
    },
    countries: { one: "Country", other: "Countries" },
    projects: {
      one: "Project",
      other: "Projects",
      values: { status: { active: "Active", paused: "Paused", done: "Done" } },
    },
  },
  nav: {
    operations: "Operations",
    reference: "Reference",
    system: "System",
    dashboard: "Dashboard",
    settings: "Settings",
  },
  customers: {
    blockFirst: "Block the customer before deleting it.",
    alreadyBlocked: "This customer is already blocked.",
    blockTitle: "Block {count, plural, one {this customer} other {# customers}}?",
    blockDescription: "They can't place orders until unblocked.",
    blocked: "{count, plural, one {Customer blocked} other {# customers blocked}}",
  },
  orders: {
    onlyPending: "Only pending orders can be marked paid.",
    markedPaid: "{count, plural, one {Order marked paid} other {# orders marked paid}}",
    alreadyShipped: "A shipped order can't be cancelled.",
    cancelTitle: "Cancel {count, plural, one {this order} other {# orders}}?",
  },
  permissions: {
    readOnly: "Your role can only read.",
    adminOnly: "Only an admin can do this.",
    overLimit: "Orders over {limit, number} need an admin.",
  },
}
```

```ts
// admin/locale.ts
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale, defineLocales } from "@eskais/app-sdk"

import { enMessages } from "./messages"

export const locale = defineLocale("en", { base: en, messages: enMessages, timeZone: "Europe/Madrid" })

export const spanish = defineLocale("es", {
  base: es,
  messages: { resources: { customers: { one: "Cliente", other: "Clientes", gender: "m" } } },
  timeZone: "Europe/Madrid",
})

export const appLocales = defineLocales({ locales: [locale, spanish], default: "en", persist: { cookie: "locale" } })
```

- `defineLocales` is the app's language from here on: every definition (a resource's name, an action's label, a refusal), every method (`errors.text(error)`, `job.label()`) and every block speaks the current one and follows a switch. On the server it's the request's.

- Every message is checked when the locale is made: an invalid ICU message throws a `SyntaxError` that says where.
- A key no catalog has shows as the key itself, so a missing text is visible, not blank.
- `defineLocale.strict(code, { resources, messages, base })` requires, by type, every generic key and each resource's name, fields and enum values. Use it once the app's catalog is complete.
- Keep catalogs as JSON files in the app, one per language (`messages/en.json`, `messages/es.json`): `defineLocale` takes the parsed object, and `app-sdk i18n check` reads them.

### Check the catalogs before you report

Run `npx app-sdk i18n check` (`pnpm exec`, `bunx`) after any step that adds or changes words, and in CI. It's deterministic and offline. It finds the `messages/`, `locales/` or `i18n/` folders of the project (`--messages <dir>` names them) and reads the `msg("…")` and `t("…")` keys of the sources (`--src <dir>`).

- Errors fail it: a key one language lacks or only one has, a key the code uses that no catalog has, ICU syntax, and placeholders that differ between languages. Fix every one; a step with an error isn't done.
- Warnings name a key that repeats a shipped word (use the `std`, `stdField` or `stdState` key it names, or delete the resource's field key) and a short text worded in several places (keep one key). Fix them unless the words only look alike ("Address" of a web page isn't a postal address). `--strict` fails on them too.
- `--max-action-words 3` also fails on long action labels; `--json` prints the problems for a tool.
- `machine-translation` warns while a language still lists machine translations in its `<code>.meta.json` (below): review them before you report.

### Machine translations need a person

`npx app-sdk i18n translate --to fr,de --provider <command|url>` fills the keys the default language has and those languages lack. The package ships no AI SDK and no key, and sends nothing without `--provider`: the provider is the project's own command (it gets the request as JSON on standard input, reads its keys from its environment and prints `{ "translations": { "<key>": "…" } }`) or an `http(s)://` endpoint that takes the same JSON as a POST. Never put an API key in the command line or in code.

- A translation that breaks ICU, changes the placeholders or drops a rich-text tag is rejected and the key stays missing: fix the provider or word it yourself. `--dry-run` shows what it would write.
- Each translation it writes is listed in `<code>.meta.json` beside the catalog (`{ "machine": { "<key>": { "source", "provider" } } }`). It stays a draft: a person reads each one in context, then deletes its entry. Don't delete entries you didn't review, and don't report a step done while `i18n check` still warns `machine-translation`.
- `npx app-sdk i18n audit` prints short labels whose translation is much longer than the default language's; `--ai --provider <command|url>` also asks the provider about tone and length. It never writes: apply what you agree with by hand.

### When a block's sentence isn't the one you need

Every block text comes from the catalog, so change the text, never the screen. A generic key (`notFound`, `confirmRemove`, `editConflict.changed`…) set at the top level changes it everywhere; the same key under `resources.<key>` changes it for that resource's blocks only, with the same values:

```ts
// admin/task-messages.ts
import type { MessagesInput } from "@eskais/app-sdk"

export const taskMessages = {
  resources: {
    tasks: {
      one: "task",
      other: "tasks",
      notFound: "Task not found.", // ResourceDetail, ResourceForm, NavNotFound resource={tasks}
      confirmRemove: "Delete task?", // the delete confirmation; {target} and {count} are there if you need them
      confirmRemoveDescription: "Its comments are deleted too.",
      editConflict: {
        changed: "Someone else saved this task first.",
        changedDescription: "Reload to see their version.",
      },
    },
  },
} satisfies MessagesInput
```

| To change                                      | Set                                                                                                                                                             |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A record that doesn't exist, or can't be seen  | `resources.<key>.notFound`, `.forbidden`; `NavNotFound resource={tasks}` in a record's `not-found.tsx`                                                          |
| A page no route has, or the session can't open | `notFoundPage`, `forbiddenPage`; or `NavNotFound title description`, `NavForbidden title reason`                                                                |
| The delete confirmation                        | `resources.<key>.confirmRemove`, `.confirmRemoveDescription`, `.remove`, `.cancel`; `.confirmRemoveButton` when its button says more than the one that opens it |
| An action's confirmation                       | its `confirm: { title, description, confirmLabel, cancelLabel }` ("Keep order")                                                                                 |
| The stale-save alert                           | `resources.<key>.editConflict.changed`, `.changedDescription`; or `ResourceConflictAlert title description`                                                     |
| A countdown past a day ("2d 1h")               | `TimeLeft largestUnit="hour"`, `fmt.duration(ms, { largestUnit: DurationUnit.hour })`                                                                           |

A `labels` object given to the `DataLayer` replaces the catalog, and these with it.

`useText()` called in the handler that ran `setLocale` speaks the new language, so a toast after a switch is worded in it.

## Texts in definitions

A `Text` is a string, `msg("key", values)`, or `(t, locale) => string`. It is worded when it shows, in the app's language. Write `msg()`, never a literal sentence:

```ts
// admin/remind.ts
import { defineAction, msg } from "@eskais/app-sdk"

import { orders } from "./resources"
import { OrderStatus, type Order } from "./schemas"

export const remindOrder = defineAction<Order>({
  id: "orders.remind",
  resource: orders,
  label: msg("orders.remind"),
  can: (row) => row?.status === OrderStatus.pending || { allowed: false, reason: msg("orders.onlyPendingReminder") },
  run: async (target, _input, { signal }) => {
    await fetch("/api/orders/remind", { method: "POST", body: JSON.stringify(target), signal })
  },
  success: msg("orders.reminded"),
})
```

`resolveText(text)` and `refusalIn(answer)` word a `Text` or a refusal yourself, in the app's language. For your own components' words, use `useText()` from `@eskais/app-sdk/react`; don't write a hook of your own. It reads the nearest `DataLayer` or `LocaleProvider`, so it works on signed-out pages too, and the other references use it:

```tsx
// admin/order-heading.tsx
"use client"

import { msg } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"

export function OrderHeading({ count }: { count: number }) {
  const t = useText()
  return (
    <hgroup>
      <h1>{t("orders.title")}</h1>
      <p>{t("orders.count", { count })}</p>
      <p>{t(msg("orders.hint"))}</p>
    </hgroup>
  )
}
```

A key no catalog has prints as the key. The registry's `useResolveText()` (in `resource-kit`) is another thing: it words a definition's `Text` (a string, `msg(…)` or a function of `t`) the way the blocks do.

With next-intl or i18next, use their own `t` for your texts instead, and keep `resources.*` in the `eskais` namespace.

## Your app's i18n library

The adapters are structural and depend on no library.

| Library                  | Adapter                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| next-intl                | `fromNextIntl(t, { locale, timeZone })`, with `t = useTranslations("eskais")` or `await getTranslations("eskais")` |
| i18next with i18next-icu | `fromI18next(i18n, { namespace: "eskais" })`                                                                       |
| FormatJS (react-intl)    | `fromIntl(intl, { prefix: "eskais" })`; `flattenCatalog(en, "eskais")` flattens the shipped catalog                |

With next-intl, merge the shipped catalog under an `eskais` namespace in `i18n/request.ts` (`{ eskais: { ...en, ...yours }, app: … }`), then adapt `t` where the `DataLayer` renders:

```tsx
// admin/intl-providers.tsx
"use client"

import { fromNextIntl } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useLocale, useTimeZone, useTranslations } from "next-intl"
import { useMemo, type ReactNode } from "react"

export function IntlProviders({ children }: { children: ReactNode }) {
  const t = useTranslations("eskais")
  const code = useLocale()
  const timeZone = useTimeZone()
  const locale = useMemo(
    () => fromNextIntl(t, { locale: code, ...(timeZone === undefined ? {} : { timeZone }) }),
    [t, code, timeZone],
  )
  return <DataLayer locale={locale}>{children}</DataLayer>
}
```

`locale` is required for next-intl. Without it, `Intl` formats in the process's language and the server and browser disagree.

With several languages, keep next-intl for your own words and let `defineLocales` own the language: build each `defineLocale` from the same catalogs (`base: messages.eskais`), return `await requestLocale()` from next-intl's `getRequestConfig`, and render the `LocaleProvider` below (with `NavLocale`) instead of adapting `t`. Its `onLocaleChange` calls `router.refresh()`, so next-intl's words follow a switch.

## The app's language: `defineLocales`

`defineLocales` in `admin/locale.ts` above is the whole setup. Give it to the provider where the app renders, and resolve the request's language on the server with it, once per request: after sign-in the profile's, before it the cookie a choice left, then `Accept-Language`.

```ts
// i18n/request-locale.ts
import { isRecord } from "@eskais/app-sdk"
import { nextLocale } from "@eskais/app-sdk/next/server"

import { appLocales } from "../admin/locale"

async function profileLocale(cookie: string | null) {
  if (cookie === null) return undefined
  const response = await fetch(`${process.env.BACKEND_URL ?? ""}/api/session`, { headers: { cookie } })
  if (!response.ok) return undefined
  const body: unknown = await response.json()
  const user = isRecord(body) && isRecord(body.user) ? body.user : undefined
  return typeof user?.locale === "string" ? user.locale : undefined
}

export const requestLocale = nextLocale({
  locales: appLocales,
  profile: ({ headers }) => profileLocale(headers.get("cookie")),
})
```

Awaiting `requestLocale()` in the layout also makes it the language of every text the request's server components word. Pass the code to the client (a `Locale` holds functions, so it can't cross from a server component):

```tsx
// app/locale-provider.tsx
"use client"

import { LocaleProvider, useFormat, useText } from "@eskais/app-sdk/react"
import { useRouter } from "next/navigation"
import type { ReactNode } from "react"

import { NavLocale } from "@/components/ui/nav-locale"

import { appLocales } from "../admin/locale"

export function AppLocale({ locale, children }: { locale: string; children: ReactNode }) {
  const router = useRouter()
  return (
    <LocaleProvider locale={locale} locales={appLocales} onLocaleChange={() => router.refresh()}>
      {children}
    </LocaleProvider>
  )
}

export function BookingTitle({ startsAt }: { startsAt: string }) {
  const t = useText()
  const fmt = useFormat()
  return (
    <header>
      <h1>{t("bookings.title")}</h1>
      <p>{t("bookings.at", { when: fmt.dateTime(startsAt) })}</p>
      <NavLocale />
    </header>
  )
}
```

- The layout renders `<AppLocale locale={await requestLocale()}>` and `<html lang>` with the same code, so the server's text matches the browser's on hydration. A `DataLayer` inside takes the provider's language; one with no provider above takes `locales={appLocales}` itself.
- `NavLocale` (the `nav-locale` block) lists the languages by their own names and switches the app without a reload; `useLocales()` gives `{ current, available, set }` for a switcher of your own. `set` saves the choice in the cookie, calls `onChange` and `onLocaleChange` (save it to the profile there), and is refused with why for a code the app doesn't ship.
- A page with no session (signed out, public) takes `LocaleProvider` alone: `useFormat`, `useText` and `msg()` need no `DataLayer`, data client or TanStack Query.
- In a route handler or a server action, `withLocale(appLocales.fromRequest(request), () => …)` from `@eskais/app-sdk/next/server` words everything inside in the request's language, kept per call. `resourceHandler` does it itself; pass `locale: requestLocale` so the profile decides there too.
- In a client component, word text through the hooks (`useText`, `useLocalized`, `useLabels`, `useErrorText`, `useFormat`) or pass their locale: `useLocalized(action).label`, `errors.text(error, useLocale().locale)`. The bare forms (`action.label`, `errors.text(error)`) read `appLocale`, which on the server is only the request scope of server components and route handlers: a client component's server render would word them in the default language and fail to hydrate. Call `usePermissionSession` under the `LocaleProvider` (or pass the locale) so its refusals are in the provider's language.
- To word one text in another language, pass the locale: `errors.text(error, english)`, `action.in(english).label`. That's an override for one call (an English log line), never how the app's language arrives.
- `pickLocale`, `negotiateLocale` and `appLocales.fromRequest(headers)` are the same rules without Next.js.

Per-tenant overrides of catalog strings: see multi-tenancy.md, `messages`.

## Time zone

`defineLocale(code, { timeZone })`, the adapters' `timeZone` or `DataLayer timeZone` set the IANA zone dates show in. Without one it's `UTC`, never the runtime's zone, which differs between server and browser.

## Formatting

`useFormat()` formats dates, relative times, durations, numbers, currencies, percents, file sizes and lists in the `DataLayer`'s language and time zone. It prints the same on the server and in the browser. Never call `toLocaleString()` or `new Intl.DateTimeFormat()` in render.

```tsx
// admin/order-summary.tsx
"use client"

import { DateLength } from "@eskais/app-sdk"
import { useFormat } from "@eskais/app-sdk/react"

import type { Order } from "./schemas"

export function OrderSummary({ order }: { order: Order }) {
  const fmt = useFormat({ currency: "EUR" })
  return (
    <p className="text-body-sm text-muted-foreground">
      {fmt.currency(order.total)} · {fmt.relative(order.placedAt)} · {fmt.date(order.placedAt, DateLength.long)}
    </p>
  )
}
```

- `relative` prints the date until the page has hydrated, so both renders agree. After that it re-renders once a minute on the shared clock.
- `duration(ms, { style, maxUnits, smallestUnit, largestUnit })` writes a length of time in its two largest units, its sign ignored: "1h 29m" (`DurationStyle.narrow`, the default), "1 hr, 29 min" or "1 hour, 29 minutes", in the locale through `Intl.DurationFormat` where the runtime has it and the same CLDR units otherwise, so server and browser agree. What's below `smallestUnit` is dropped, never rounded up, and what's above `largestUnit` counts in it (`DurationUnit.hour`: "49h 30m"). For a countdown, see "The shared clock" in `references/async-and-live.md`.
- `currency(value)` without a code, and without `currency` in the options, throws.
- `format(locale, options)` is the same formatter without React, on the server.

## Money: currencies and amounts in cents

`currency` on a column or field says its number is money: an ISO 4217 code, or a function of the record. `minorUnits: true` says the backend stores whole cents (1234 is 12.34 €). Declare it once, on the column or the field; the other one and the filter of the same key take it.

```ts
// admin/orders.ts
import { defineResource, embeds, quantityTimes, restService } from "@eskais/app-sdk"
import { z } from "zod"

const orderLine = z.object({ id: z.number(), product: z.string(), price: z.int(), quantity: z.int() })
const order = z.object({
  id: z.number(),
  number: z.string(),
  currency: z.enum(["EUR", "JPY", "BHD"]),
  total: z.int().min(100), // in cents: 1 € or more
  lines: z.array(orderLine).optional(),
})
type Order = z.infer<typeof order>

export const orders = defineResource<Order>()({
  key: "orders",
  schema: order,
  service: restService<Order, number>("/api/orders"),
  relations: { lines: embeds(z.array(orderLine)) },
  columns: [{ key: "number" }, { key: "total", minorUnits: true, currency: (row) => row.currency }],
  fields: [
    { key: "currency" },
    { key: "total" },
    {
      key: "lines",
      fields: [{ key: "price", minorUnits: true, currency: (_line, record) => String(record.currency) }],
      total: { amount: quantityTimes("price") },
    },
  ],
})
```

- Never divide or multiply by 100, in a service, a form or a `render`. The decimals are the currency's: none for JPY, three for BHD.
- **Stored in code, shown to whoever reads.** The schema, the service, the URL, saved views, a metric's `target` and your own functions have 1234. People and agents see and give 12.34 everywhere, and files are imported and exported with 12.34.
- The schema's `min`, `max` and `multipleOf` are in cents, and the field shows them in the unit people type. 12.345 € is refused with "Use at most 2 decimals.", never rounded.
- A filter or a metric over records in several currencies needs a `currency` of its own (`defineMetric` throws without it); a filter reads in the locale's otherwise.
- In your own UI: `fmt.currency(row.total, row.currency, { minorUnits: true })`, and `toMinorUnits(12.34, "EUR")` or `fromMinorUnits(1234, "EUR")`.
- A backend that stores 12.34 needs only `currency`.

## Calendar days

A `YYYY-MM-DD` value (a due date, a booking's day) is a calendar day, not an instant. `fmt.date("2026-12-06")` and `fmt.day("2026-12-06")` print Dec 6 in every zone, so don't pin `timeZone: "UTC"` by hand. `plainDate` does the arithmetic without a zone:

```ts
import { format, plainDate } from "@eskais/app-sdk"

const fmt = format("en", { timeZone: "America/Los_Angeles" })

export function dueText(dueDate: string | null) {
  if (dueDate === null) return ""
  const today = plainDate.today(fmt.timeZone)
  const overdue = plainDate.compare(dueDate, today) < 0
  return overdue ? `Overdue since ${fmt.day(dueDate)}` : fmt.day(dueDate)
}

export const nextWeek = plainDate.add("2026-12-06", 7) // "2026-12-13"; plainDate.weekday("2026-12-06") is 0, a Sunday
```

`fmt.day(instant)` prints the day an instant falls on in the formatter's zone; `plainDate.of(instant, zone)` gives it as `YYYY-MM-DD`. Read `today` in an effect or a handler, not during a server render.

## Links inside a sentence

A message with tags keeps the link inside each language's sentence, instead of concatenating fragments:

```tsx
// admin/terms-note.tsx
"use client"

import { RichText, useText } from "@eskais/app-sdk/react"

export function TermsNote() {
  const t = useText()
  return (
    <RichText text={t("legal.readTerms")} tags={{ link: <a href="/legal/terms" className="text-link underline" /> }} />
  )
}
```

The message reads `"Read the <link>terms of service</link>."`. Only the tags named in `tags` become elements, so a value can't add markup.
