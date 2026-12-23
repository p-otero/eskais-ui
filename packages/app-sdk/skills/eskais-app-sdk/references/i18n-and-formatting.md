# Languages and formatting

Write each word where you declare the thing it names: a field's `label`, a resource's `one` and `other` (English can leave both out: the key's words show), an action's `label`. That is the app's source language. A screen's own sentences go in `defineWords`, and another language is a `translate` of each definition. There is nothing else to keep in step.

The language is the app's: `defineApp({ locales })` has them, the default first. Never pass a locale to a method or a hook.

## A screen's sentences

```ts
// admin/order-words.ts
import { defineWords } from "@eskais/app-sdk"

export const orderWords = defineWords("orders-screen", {
  title: "Orders",
  hint: "Refunds reach the customer in two days.",
  refunded: "Refunded {amount}",
  late: "{count, plural, one {# order is} other {# orders are}} late",
})
```

```tsx
// admin/order-heading.tsx
"use client"

import { useText } from "@eskais/app-sdk/react"

import { orderWords } from "./order-words"

export function OrderHeading({ late }: { late: number }) {
  const t = useText()
  return (
    <hgroup>
      <h1>{t(orderWords.title)}</h1>
      <p>{t(orderWords.late({ count: late }))}</p>
    </hgroup>
  )
}
```

- A sentence without placeholders is a message. One with `{amount}` is a function that asks for `amount`, so a misspelled or missing one doesn't compile.
- Wherever a `define…` takes a text (a label, a reason, a confirmation, a toast), give it a string or one of these. A string that a translation must reach and that isn't a label goes in `defineWords`.
- A plain text is the source language's, so its translation goes before it; a message (`words.refunded`) or a function already answers in the reader's language, so it goes before any translation. It's the same for a resource, a field, an action, settings and values.
- The first argument names the scope: another language loads its words by it.
- An amount or a date inside a sentence formats itself in the reader's language: `words.refunded({ amount: formatted((locale) => format(locale).currency(1250)) })`.

## Another language

`translate` gives one definition's words, in the definition's own shape. **A missing label, a word it doesn't have, or another placeholder doesn't compile**:

```ts
// admin/es/customers.ts
import { translate } from "@eskais/app-sdk"

import { countries, customers, customerStatus } from "../resources"

export default [
  translate(customers, "es", {
    one: "Cliente",
    other: "Clientes",
    fields: {
      name: "Nombre",
      email: "Correo",
      country: "País",
      taxId: "NIF",
      status: "Estado",
      createdAt: "Cliente desde",
    },
  }),
  translate(customerStatus, "es", { active: "Activo", blocked: "Bloqueado" }),
  translate(countries, "es", { one: "País", other: "Países", fields: { code: "Código", name: "Nombre" } }),
]
```

```ts
// admin/es/orders.ts
import { translate } from "@eskais/app-sdk"

import { orderWords } from "../order-words"
import { refundOrder, refundReason } from "../refund-order"
import { orders, orderStatus } from "../resources"

export default [
  translate(orders, "es", {
    one: "Pedido",
    other: "Pedidos",
    fields: { number: "Pedido", customer: "Cliente", total: "Total", status: "Estado", placedAt: "Fecha" },
  }),
  translate(orderStatus, "es", { pending: "Pendiente", paid: "Pagado", shipped: "Enviado", cancelled: "Cancelado" }),
  translate(refundOrder, "es", {
    label: "Reembolsar",
    fields: { amount: "Importe", reason: "Motivo", note: "Nota" },
  }),
  translate(refundReason, "es", { damaged: "Dañado", late: "Tarde", other: "Otro" }),
  translate(orderWords, "es", {
    title: "Pedidos",
    hint: "El reembolso llega al cliente en dos días.",
    refunded: "Reembolsado {amount}",
    late: "{count, plural, one {# pedido va} other {# pedidos van}} con retraso",
  }),
]
```

Every other sentence you write in a definition stays there too, and its translation takes it under the same name. It's optional: until a language has it, the source's shows and `npx app-sdk check` warns. The check reads every `defineSettings`, `defineValues` and `defineWords` of the sources too, and warns of a translation for a sentence the definition doesn't write (an action's `success`, a resource's `newRows`). It takes the languages from `defineApp`'s `locales`, or from the module that exports them.

In 0.13 workflows, consent, jobs, metrics and uploads keep their words in the catalogs, by `msg("…")`: `translate` takes only a workflow's transitions (`orderWorkflow.actions.approve`), which are actions.

```ts
// admin/visits.ts
import { defineAction, defineResource, hasMany, restService } from "@eskais/app-sdk"

import { lines, number, text } from "@/components/ui/fields"

import { orders } from "./resources"

export const visits = defineResource("visits", {
  one: "Visit",
  other: "Visits",
  service: restService("/api/visits"),
  title: (row) => row.reason,
  fields: {
    id: number(),
    reason: text({ label: "Reason", description: "In the owner's words.", placeholder: "Limping since yesterday" }),
    vet: text({
      label: "Vet",
      nullable: true,
      column: { empty: "Unassigned" },
      filter: { allLabel: "The whole team", tokens: [{ value: "me", label: "Me" }] },
    }),
    lines: lines({ product: text({ label: "Product" }), quantity: number({ label: "Quantity" }) }, { label: "Lines" }),
  },
  groups: [{ id: "visit", label: "The visit", description: "What the owner tells us.", fields: ["reason", "vet"] }],
  related: { orders: hasMany(() => orders, { foreignKey: "visitId", label: "Bills" }) },
  submit: { create: "Book" },
})

export const cancelVisit = defineAction(visits, {
  id: "visits.cancel",
  label: "Cancel",
  description: "Tells the owner.",
  confirm: { title: "Cancel the visit?", confirmLabel: "Cancel visit", cancelLabel: "Keep it" },
  request: { path: "{id}/cancel" },
  success: "Visit cancelled",
  error: { 409: "It has already started." },
})
```

```ts
// admin/es/visits.ts
import { translate } from "@eskais/app-sdk"

import { cancelVisit, visits } from "../visits"

export default [
  translate(visits, "es", {
    one: "Visita",
    other: "Visitas",
    fields: {
      reason: { label: "Motivo", description: "Con las palabras del dueño.", placeholder: "Cojea desde ayer" },
      vet: { label: "Atiende", empty: "Sin asignar", allLabel: "Todo el equipo", tokens: { me: "Yo" } },
      lines: { label: "Líneas", fields: { product: "Producto", quantity: "Cantidad" } },
    },
    groups: { visit: { label: "La visita", description: "Lo que cuenta el dueño." } },
    related: { orders: "Facturas" },
    submit: { create: "Reservar" },
  }),
  translate(cancelVisit, "es", {
    label: "Cancelar",
    description: "Avisa al dueño.",
    confirm: { title: "¿Cancelar la visita?", confirmLabel: "Cancelar visita", cancelLabel: "Conservarla" },
    success: "Visita cancelada",
    error: { 409: "Ya ha empezado." },
  }),
]
```

A field takes its label, or an object with the other words it says; its lines or its group's fields go inside, under `fields`.

| Written in the definition                                          | In `translate`                                                    |
| ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| a field's `label`, `description`, `placeholder`                    | the same names under `fields.<key>`                               |
| `column: { empty }`, `filter: { allLabel, tokens }`                | `empty`, `allLabel`, `tokens: { <value>: "…" }`                   |
| a `choice`'s list written in place, a text's `suggestions`         | `values: { <value>: "…" }`, `suggestions: { <value>: "…" }`       |
| `groups`, `detail.tabs`, `detail.sections`                         | `groups`, `tabs`, `sections`, by `id`                             |
| `related`, with an inline `hasMany`'s `fields`                     | `related: { <name>: "…" }` or `{ label, fields }`                 |
| `submit`, `summary: { line, stats }`, `refresh.newRowsCount.label` | `submit`, `summary: { line, stats }`, `newRows`                   |
| an action's `description`, `confirm`, `success`, `error`           | the same names; `error` is one sentence or one per status or code |

A function (`success: (done) => …`) or a `defineWords` message words itself in each language, so it isn't here.

```ts
// admin/locale.ts
import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale } from "@eskais/app-sdk"

export const locale = defineLocale("en", { timeZone: "Europe/Madrid" })

export const spanish = defineLocale("es", {
  base: es,
  timeZone: "Europe/Madrid",
  words: {
    customers: () => import("./es/customers"),
    countries: () => import("./es/customers"),
    orders: () => import("./es/orders"),
    "orders-screen": () => import("./es/orders"),
  },
})
```

- `words` has a loader per scope: a resource's key, or a `defineWords`' name. It loads when something of that scope first shows, and a switch of language waits for the words on the page.
- Give the languages to the app, the default first: `defineApp({ locales: [locale, spanish], localeChoice: { persist: { cookie: "locale" } } })`. Every definition, method and block speaks the current one. On the server it's the request's.
- `base` is the package's own words: buttons, empty states, errors. It ships `en`, `es`, `fr`, `de` and `pt` (European Portuguese: give it the code `pt-PT` for Portugal's date formats). French, German and Portuguese are beta: no native speaker has reviewed them yet.

## The catalog: the package's words, and yours over them

A sentence of the package you want to say another way goes in the locale's `messages`, an ICU MessageFormat catalog. They win over the package's and over a translation:

| Key under `resources.<key>`    | Changes                                                              |
| ------------------------------ | -------------------------------------------------------------------- |
| `notFound`, `forbidden`        | a record that isn't there, or can't be seen                          |
| `create`                       | the New button, when "New {one}" doesn't fit                         |
| `confirmRemove`                | the delete confirmation                                              |
| `errors.<field>.<code>`        | a backend's code for one field                                       |
| `did.<action>`, `steps.<step>` | what an action did, in the record's history, and the stage it was in |
| `gender`                       | the gender the package's messages agree with                         |

- `msg("key", values)` names a message of a catalog. Use it for the package's own words, `msg(std.save)`, `t(std.cancel)`: `std` has `edit`, `remove`, `open`, `close`, `back`, `next`, `retry`, `confirm`, `yes`… and `stdState` a state that reads differently from its verb. Never write a word the package has.
- An invalid ICU message throws a `SyntaxError` that says where, when the locale is made. A key no catalog has shows as the key itself.
- With the app's words in JSON catalogs already (`messages/en.json`), they keep working: `defineLocale("en", { base: en, messages })`, read with `msg("orders.title")` or `t("orders.title")`.

### Check the catalogs before you report

Run `npx app-sdk i18n check` (`pnpm exec`, `bunx`) after any step that adds or changes words, and in CI. It's deterministic and offline. It finds the `messages/`, `locales/` or `i18n/` folders of the project (`--messages <dir>` names them) and reads the `msg("…")` and `t("…")` keys of the sources (`--src <dir>`), a next-intl `t` with the namespace of its `useTranslations("app.orders")` or `getTranslations`. With no catalog it exits 0 and says there's nothing to check: `npx app-sdk check` is the one that reads the words in the definitions.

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

## Texts from your code

A `Text` is a string, a sentence of `defineWords`, `msg("key", values)` or `(t, locale) => string`. It is worded when it shows. `resolveText(text)` words one yourself, in the app's language.

In a component, `useText()` from `@eskais/app-sdk/react` reads the nearest `DataLayer` or `LocaleProvider`, so it works on signed-out pages too; don't write a hook of your own. The registry's `useResolveText()` (in `resource-kit`) is another thing: it words a definition's `Text` the way the blocks do.

With next-intl or i18next, use their own `t` for your texts instead, and keep `resources.*` in the `eskais` namespace.

## Your app's i18n library

The adapters come from `@eskais/app-sdk/i18n`. They are structural and depend on no library.

| Library                  | Adapter                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| next-intl                | `fromNextIntl(t, { locale, timeZone })`, with `t = useTranslations("eskais")` or `await getTranslations("eskais")` |
| i18next with i18next-icu | `fromI18next(i18n, { namespace: "eskais" })`                                                                       |
| FormatJS (react-intl)    | `fromIntl(intl, { prefix: "eskais" })`                                                                             |

With next-intl, merge the shipped catalog under an `eskais` namespace in `i18n/request.ts` (`{ eskais: { ...en, ...yours }, app: … }`), then adapt `t` where the `DataLayer` renders:

```tsx
// admin/intl-providers.tsx
"use client"

import { fromNextIntl } from "@eskais/app-sdk/i18n"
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

With several languages, keep next-intl for your own words and let the app's `locales` own the language: build each `defineLocale` from the same catalogs (`base: messages.eskais`), return `await requestLocale()` from next-intl's `getRequestConfig`, and render the `LocaleProvider` below (with `NavLocale`) instead of adapting `t`. Its `onLocaleChange` calls `router.refresh()`, so next-intl's words follow a switch.

## The app's language: `locales`

The app's `locales` and `localeChoice` above are the whole setup. Give `app.locales` to the provider where the app renders, and resolve the request's language on the server with it, once per request: after sign-in the profile's, before it the cookie a choice left, then `Accept-Language`.

```ts
// i18n/request-locale.ts
import { nextLocale } from "@eskais/app-sdk/next/server"
import { z } from "zod"

import { app } from "../admin/app"

async function profileLocale(cookie: string | null) {
  if (cookie === null) return undefined
  const response = await fetch(`${process.env.BACKEND_URL ?? ""}/api/session`, { headers: { cookie } })
  if (!response.ok) return undefined
  const body: unknown = await response.json()
  const parsed = z.object({ user: z.object({ locale: z.string() }) }).safeParse(body)
  return parsed.success ? parsed.data.user.locale : undefined
}

export const requestLocale = nextLocale({
  locales: app.locales,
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

import { app } from "../admin/app"

export function AppLocale({ locale, children }: { locale: string; children: ReactNode }) {
  const router = useRouter()
  return (
    <LocaleProvider locale={locale} locales={app.locales} onLocaleChange={() => router.refresh()}>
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

- The layout renders `<AppLocale locale={await requestLocale()}>` and `<html lang>` with the same code, so the server's text matches the browser's on hydration. A `DataLayer` inside takes the provider's language; one with no provider above reads its app's `locales` itself.
- `NavLocale` (the `nav-locale` block) lists the languages by their own names and switches the app without a reload; `useLocales()` gives `{ current, available, set }` for a switcher of your own. `set` saves the choice in the cookie, calls `onChange` and `onLocaleChange` (save it to the profile there), and is refused with why for a code the app doesn't ship.
- A page with no session (signed out, public) takes `LocaleProvider` alone: `useFormat`, `useText` and `msg()` need no `DataLayer`, data client or TanStack Query.
- In a route handler or a server action, `withLocale(app.locales.fromRequest(request), () => …)` from `@eskais/app-sdk/next/server` words everything inside in the request's language, kept per call. `resourceHandler` does it itself; pass `locale: requestLocale` so the profile decides there too.
- In a client component, word text through the hooks (`useText`, `useLocalized`, `useLabels`, `useErrorText`, `useFormat`) or pass their locale: `useLocalized(action).label`, `errors.text(error, useLocale().locale)`. The bare forms (`action.label`, `errors.text(error)`) read `appLocale`, which on the server is only the request scope of server components and route handlers: a client component's server render would word them in the default language and fail to hydrate. Render the `DataLayer` under the `LocaleProvider` so the session's refusals are in the provider's language.
- To word one text in another language, pass the locale: `errors.text(error, english)`, `action.in(english).label`. That's an override for one call (an English log line), never how the app's language arrives.
- `app.locales.fromRequest(headers)` is the same rules without Next.js.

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

import type { Order } from "./resources"

export function OrderSummary({ order }: { order: Order }) {
  const fmt = useFormat()
  return (
    <p className="text-body-sm text-muted-foreground">
      {fmt.currency(order.total)} · {fmt.relative(order.placedAt)} · {fmt.date(order.placedAt, DateLength.long)}
    </p>
  )
}
```

- `relative` prints the date until the page has hydrated, so both renders agree. After that it re-renders once a minute on the shared clock.
- `duration(ms, { style, maxUnits, smallestUnit, largestUnit })` writes a length of time in its two largest units, its sign ignored: "1h 29m" (`DurationStyle.narrow`, the default), "1 hr, 29 min" or "1 hour, 29 minutes", in the locale through `Intl.DurationFormat` where the runtime has it and the same CLDR units otherwise, so server and browser agree. What's below `smallestUnit` is dropped, never rounded up, and what's above `largestUnit` counts in it (`DurationUnit.hour`: "49h 30m"). For a countdown, see "The shared clock" in `references/async-and-live.md`.
- `currency(value)` reads the app's money: its currency and its units, so 1234 cents is "€12.34". `currency(value, "USD")` is another currency's, in the app's units; `{ minorUnits: false }` is for an amount that isn't in them, one your code worked out. Its look goes in the second place, or the third: `currency(value, { maximumFractionDigits: 0 })`. A currency you pass and the record doesn't say (`undefined`, `null`, empty) never takes the app's: it reads "1,234 in minor units, unknown currency", as in an app that says no `money`. It never throws.
- `format(locale)` is the same formatter without React, on the server and in a definition's sentence, money included.

## Money: currencies and amounts in cents

The app says once how its backend keeps money, and every `money` field reads it: `defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })`. `MoneyUnits.minor` is whole cents (1234 is 12.34 €), `MoneyUnits.major` the amount. There is no default, since guessing wrong is a hundred times off: without it the first money field throws `"total" is money, and nothing says its units.` A field can say its own, and a record in its own currency names the field that has it:

```ts
// admin/export-orders.ts
import { data, defineResource, MoneyUnits, quantityTimes, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { lines, money, number, text } from "@/components/ui/fields"

export const exportOrders = defineResource("export-orders", {
  one: "Export order",
  other: "Export orders",
  service: restService("/api/export-orders"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true }),
    currency: data(z.string()),
    total: money({ label: "Total", currencyField: "currency", min: 100, required: true }), // 1 € or more
    insurance: money({ label: "Insurance", currency: "USD", units: MoneyUnits.major }),
    lines: lines(
      {
        product: text({ label: "Product", required: true }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        price: money({ label: "Price", required: true }),
      },
      { label: "Lines", total: { amount: quantityTimes("price") } },
    ),
  },
})
```

- Never divide or multiply by 100, in a service, a form or a `render`. The decimals are the currency's: none for JPY, three for BHD.
- **Stored in code, shown to whoever reads.** The row, the service, the URL, saved views, a metric's `target` and your own functions have 1234. People and agents see and give 12.34 everywhere, and files are imported and exported with 12.34.
- The field's `min` and `max` are in cents, and the form shows them in the unit people type. 12.345 € is refused with "Use at most 2 decimals.", never rounded, whichever units the app keeps.
- A filter or a metric over records in several currencies needs a `currency` of its own (`defineMetric` throws without it); a filter reads in the app's otherwise.
- In your own UI: `fmt.currency(row.total, row.currency)`.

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
