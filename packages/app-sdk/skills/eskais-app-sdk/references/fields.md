# A resource and its fields

A resource is one kind of record. You declare each field once, and the list, the form, the record's page, the filters, the bodies it sends, its types and its translations all come from that declaration. The other references import the resources below from `@/admin/resources`.

## One resource

```ts
// admin/resources.ts
import {
  Column,
  data,
  defineResource,
  defineValues,
  Filter,
  hasMany,
  Hidden,
  Idempotency,
  MobileSlot,
  restService,
  SortDirection,
  TextFormat,
  type Row,
} from "@eskais/app-sdk"
import { GlobeIcon, PackageIcon, UsersIcon } from "lucide-react"
import { z } from "zod/mini"

import { choice, datetime, money, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const customerStatus = defineValues({
  active: { label: "Active", tone: Tone.success },
  blocked: { label: "Blocked", tone: Tone.destructive },
})

export const orderStatus = defineValues({
  pending: { label: "Pending", tone: Tone.warning },
  paid: { label: "Paid", tone: Tone.info },
  shipped: { label: "Shipped", tone: Tone.success },
  cancelled: { label: "Cancelled", tone: Tone.neutral },
})

export const countries = defineResource("countries", {
  one: "Country",
  other: "Countries",
  icon: GlobeIcon,
  service: restService("/api/countries", { batch: true }),
  title: (row) => row.name,
  fields: {
    id: number(),
    code: text({ label: "Code", minLength: 2, maxLength: 2 }),
    name: text({ label: "Name", sortable: true }),
  },
  can: { create: Hidden, update: Hidden, remove: Hidden },
  staleTime: 60 * 60_000,
})

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  icon: UsersIcon,
  service: restService("/api/customers", { batch: true }),
  title: (row) => row.name,
  description: (row) => row.email,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, maxLength: 120, sortable: true }),
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    country: relation(() => countries, {
      label: "Country",
      show: "name",
      input: "countryId",
      required: true,
      filter: true,
    }),
    taxId: text({ label: "Tax ID", maxLength: 20, nullable: true, column: Column.optional }),
    status: choice(customerStatus, { label: "Status", filter: true }),
    createdAt: datetime({ label: "Customer since", relative: true, readOnly: true, sortable: true }),
    updatedAt: data(z.iso.datetime()),
  },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) },
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  can: {
    remove: ({ row }) =>
      row?.status === customerStatus.values.active ? { allowed: false, reason: "Block the customer first." } : true,
  },
})
export type Customer = Row<typeof customers>

// Spec: the backend's answer on each row, by action.
const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  icon: PackageIcon,
  service: restService("/api/orders", { batch: true }),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Order", readOnly: true, sortable: true }),
    customer: relation(() => customers, {
      label: "Customer",
      show: "name",
      input: "customerId",
      required: true,
      filter: true,
      column: { mobile: MobileSlot.description },
    }),
    total: money({ label: "Total", required: true, min: 0, sortable: true }),
    status: choice(orderStatus, { label: "Status", filter: Filter.multiple }),
    placedAt: datetime({ label: "Placed", relative: true, readOnly: true, sortable: true }),
    updatedAt: data(z.iso.datetime()),
    can: data(z.optional(z.object({ cancel: capability }))),
  },
  defaultSort: [{ field: "placedAt", direction: SortDirection.desc }],
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  refresh: { interval: 20_000, onFocus: true },
  concurrency: { version: (row) => row.updatedAt },
})
export type Order = Row<typeof orders>
```

- The key comes first and stays as it is: it names the cache, the agents' tools, saved views and the path (`/orders`).
- `one` and `other` are the singular and the plural. They and every label are written in the app's source language; another language is a `translate` (`i18n-and-formatting.md`).
- Leave both out, never one, when English takes them from the key: `defineResource("purchase-orders", { service, title, fields })` shows "Purchase orders" and "New purchase order". The singular follows the rules (`countries` is "Country"); write both for an irregular one (`people`, `statuses`) and in any other language, `one: "Pedido", other: "Pedidos"`. `npx app-sdk check` names each resource that would show its key's English in another language.
- `fields` follow the order the list, the form and the record show them in.
- A record needs an id: a field called `id`, or beside `fields` the one that names it, `id: "code"`. An id made of several is a function, `` id: (row) => `${row.order}-${row.line}` ``. Relations, addresses, agents and the OpenAPI document use it. Under that key a field function is read and never written, in no column, form or record page, and filters or sorts only when it says so, still off the record's page; a `label` or a `column` shows it, and `readOnly: false` lets a person type it (a country's code). `id: number()`, or `text()` for an id the backend sends as text; `data(z.number())` still names one.
- `data` is a value the app reads and nobody sees: a version, a currency, the backend's reasons. `data<Reasons>()` says its type and **checks nothing**: the row has what the backend sent, and the contract and the OpenAPI document say it's unknown. `data(schema)` checks it with a schema of your library. An app with none of its own loads no schema library.
- The service needs no type arguments: the resource types it.

Money needs its currency and its units, said once for the app. `MoneyUnits.minor` is whole cents (1234 is €12.34), `MoneyUnits.major` the amount (12.34). There is no default:

```ts
import { defineApp, MoneyUnits } from "@eskais/app-sdk"

import { countries, customers, orders } from "@/admin/resources"

export const app = defineApp({
  resources: [countries, customers, orders],
  money: { currency: "EUR", units: MoneyUnits.minor },
})
```

## Its page

```tsx
// admin/orders-screen.tsx
"use client"

import { ResourcePage } from "@/components/ui/resource-page"

import { orders } from "./resources"

export function OrdersScreen() {
  return <ResourcePage resource={orders} />
}
```

That is the list with its search, filters and sorting in the URL, the create and edit forms, and each order's page. **It shows what you declared and nothing else.** What is off, and what shows it:

| Off by default                                      | Shown by                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| a filter for a field                                | `filter: true` on the field (a range for a number, money or a date), or `Filter.multiple` |
| sorting by a column                                 | `sortable: true` on the field, or the server's name for it, `sortable: "created"`         |
| a column people turn on themselves                  | `column: Column.optional` on the field, and `columnMenu` on the page                      |
| editing in the table                                | `column: { editable: true }` on the field                                                 |
| Export                                              | `exporter`                                                                                |
| Import                                              | `importer`                                                                                |
| saved views                                         | `savedViews`; a view that declares `presets` shows them by itself                         |
| an action in each row's menu                        | `rowActions={[refund]}`                                                                   |
| Edit, Delete or history in the menu of a row        | `rowActions={[ResourceAction.update, ResourceAction.remove, ResourceAction.history]}`     |
| anything over the selected rows, the checkboxes too | `bulkActions={[ship]}`, and Delete with `bulkActions={[ResourceAction.remove]}`           |
| a count or a total beside the list                  | the resource's `summary`                                                                  |
| reloading by itself                                 | the resource's `refresh`                                                                  |
| drafts of an unfinished form                        | `draft` on the form                                                                       |

What shows without asking: New, when the service creates and `can` allows it; Edit, Delete and the resource's `actions`, on the record's page. When rows open no page, Edit and Delete go to the row's menu. A verb the person may not run stays, off, with the reason; `Hidden` leaves it out. A service without `create`, or `can: { create: Hidden }`, has no New button.

## The types it gives

```ts
// admin/order-types.ts
import type { CreateInput, ListFilter, Row, UpdateInput } from "@eskais/app-sdk"

import { orderStatus, type orders } from "./resources"

type OrderRow = Row<typeof orders>
export const nameOf = (row: OrderRow) => row.customer.name

export const draft: CreateInput<typeof orders> = { customerId: 7, total: 12_50 }
export const paid: UpdateInput<typeof orders> = { status: orderStatus.values.paid }
export const late: ListFilter<typeof orders> = { status: [orderStatus.values.pending], customerId: 7 }
```

Never write the row's type by hand beside the resource. A `readOnly` field and a `data` are in no body, a relation is sent under its `input`, and a field that isn't `required` can be left out of a create.

The app shows what the backend answers without checking it: the fields say what it promises. In development the console names each field a row doesn't fit, once, with the kind of value that came ("orders.total: the backend sent `null`…"); a production build checks nothing. `npx app-sdk contract` compares a running backend with all of them. **A field that may come as `null` says `nullable: true`**, one that only the record's own read brings says `loaded: Loaded.detail`, and one the backend may leave out is `data<Reasons | undefined>()` or `data(z.optional(…))`, optional in the row too; otherwise the row's type promises a value that may not be there.

## Field functions

Import them from `@/components/ui/fields` (item `fields`): each brings its cell, its control and its filter, and a form's control loads with the first form that shows it.

| Function                   | The record holds                                                                    | Its own options                                                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                     | a string                                                                            | `format: TextFormat.multiline`, `markdown`, `email`, `phone`, `url`, `password`; `minLength`, `maxLength`; `matches: "password"`, typed twice and never sent; `trim: false` keeps the spaces at its ends |
| `number`                   | a number that isn't money                                                           | `min`, `max`, `integer`, `step`                                                                                                                                                                          |
| `money`                    | a number in the app's units                                                         | `currency`, `units`, `currencyField` (the row's own currency, or a related record's), `min`, `max`                                                                                                       |
| `date`, `datetime`, `time` | `2026-12-22`, an instant, `09:30`                                                   | `min`, `max`; `datetime({ relative: true })` reads "3 hours ago"                                                                                                                                         |
| `duration`, `color`        | `PT1H30M`, `#0a7cff`                                                                |                                                                                                                                                                                                          |
| `choice(values)`           | one of a `defineValues`, or of a list: `[{ value: 1, label: "High" }]`, numbers too | `look: ChoiceLook.status`, `badge`, `text`; `control: ChoiceControl.radio`, `select`; `multiple`; `offered`, the values a form offers                                                                    |
| `flag`                     | `true` or `false`                                                                   | `control: FlagControl.switch`, `checkbox`                                                                                                                                                                |
| `tags`                     | a list of free words                                                                | `suggestions`, `min`, `max`                                                                                                                                                                              |
| `relation(() => other)`    | `{ id, name }`                                                                      | `show`, `input`, `columns`, `multiple`, `load`, `create`, `denied`                                                                                                                                       |
| `file`, `image`            | the stored file's reference                                                         | `upload`, `multiple`; `image` takes `look: ImageLook.avatar` and `altField`                                                                                                                              |
| `lines(fields)`            | a list of records of its own                                                        | `min`, `max`, `total`, `layout`, `hidden`, `locked`                                                                                                                                                      |
| `group(fields)`            | one record inside the record                                                        | `hidden`, `locked`                                                                                                                                                                                       |
| `recurrence`               | how often it repeats                                                                | `series`                                                                                                                                                                                                 |
| `data<Type>()`             | the type, which nothing checks                                                      | none: it is read and never shown                                                                                                                                                                         |
| `data(schema)`             | what the schema says, checked                                                       | none: it is read and never shown                                                                                                                                                                         |

With `multiple: true`, a `choice`, a `relation`, a `file` or an `image` takes `min` and `max` too: how many it holds.

Every one but `data` also takes:

| Option                                | What it does                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `label`, `description`, `placeholder` | its words                                                                                                                 |
| `required`                            | a create must bring it, and a form won't save it empty; a list may be empty unless it says `min: 1`; only while it shows  |
| `readOnly`                            | shown, never written                                                                                                      |
| `only: Stage.create`                  | written in a create only (an SKU), or `Stage.update`, in an edit only                                                     |
| `sortable`, `filter`                  | see "Its page". `filter: { by, allLabel, tokens, initial }` says the rest                                                 |
| `column`                              | `false` keeps it out of the list, not of the record; `Column.optional`; `{ width, align, mobile, link, editable, empty }` |
| `form`                                | `false` keeps it out of the form; `{ colSpan: 2 }` gives it the full width                                                |
| `nullable`, `loaded`                  | what the backend may leave empty, or send only with the record                                                            |
| `can`                                 | who sees it: `({ has }) => has(…) \|\| Hidden`; anything but `true` hides it, and `locked` shows it without editing       |
| `validate`                            | a rule over its value: the sentence, or nothing                                                                           |
| `schema`                              | a check of your schema library, for what no option says                                                                   |
| `display`                             | the text shown in place of the value, from it and the row: see below                                                      |
| `computed: true`                      | worked out from the row by the resource's `computed`: see "Rules"                                                         |
| `transient`                           | only in the form, never sent. For a repeated password, `matches`                                                          |

`display` gets the row second. Say the fields of it that you read, and the resource checks its rows have them:

```ts
import { text } from "@/components/ui/fields"

const fields = {
  // Someone invited has no name yet.
  name: text({ label: "Name", display: (name, row: { email: string }) => name || row.email }),
  email: text({ label: "Email", required: true }),
}
```

In `lines` or a `group` the row is the line or the group. A value that's `null` reads as the column's `empty`, without asking `display`, and a column's total, which has no row, in the column's own format. With `defineResource<Member>()` the row can be `Member`; `Row<typeof members>` can't be, since `display` is part of what gives it.

## Rules

A rule over one value is the field's `validate`. A rule that reads other fields or the record is the resource's `check`:

```ts
// admin/invoices.ts
import { data, defineResource, Hidden, restService, SortDirection, Stage } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { date, flag, money, number, relation, text } from "@/components/ui/fields"

import { customers } from "./resources"

export const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: restService("/api/invoices"),
  title: (row) => row.number,
  heading: (row) => `Invoice ${row.number}`,
  fields: {
    id: number(),
    number: text({
      label: "Number",
      required: true,
      only: Stage.create,
      validate: (number) => !number.startsWith("INV-") && "Starts with INV-.",
    }),
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", required: true }),
    issuedOn: date({ label: "Issued", required: true, sortable: "issued", filter: true }),
    dueOn: date({ label: "Due", required: true }),
    currency: data(z.string()),
    total: money({ label: "Total", currencyField: "currency", required: true }),
    paid: money({ label: "Paid", currencyField: "currency", readOnly: true }),
    balance: money({ label: "Balance", currencyField: "currency", computed: true, sortable: true }),
    margin: money({ label: "Margin", readOnly: true, nullable: true, can: ({ has }) => has("orders.audit") || Hidden }),
    reminders: flag({ label: "Send reminders" }),
    remindOn: date({ label: "Remind on", nullable: true }),
  },
  computed: { balance: (row) => row.total - row.paid },
  filters: { overdue: flag({ label: "Overdue only" }) },
  groups: [{ id: "dates", label: "Dates", fields: ["issuedOn", "dueOn"] }],
  check: (values, { row }) => ({
    dueOn: values.dueOn < values.issuedOn ? "Due before it was issued." : undefined,
    total: row !== undefined && values.total < row.paid ? "Less than what's paid." : undefined,
  }),
  hidden: { remindOn: (values) => values.reminders !== true },
  locked: { total: (_values, { row }) => row !== undefined && row.paid > 0 },
  defaults: { reminders: true },
  submit: { create: "Issue invoice" },
  messages: { created: (row) => `Invoice ${row.number} issued.` },
  defaultSort: [{ field: "issuedOn", direction: SortDirection.desc }],
})
```

- `check` runs in a create, where `row` is `undefined`, and in an edit. It answers a sentence per field.
- `hidden` leaves a field out of the form as its values change. A hidden field isn't asked for, even when it's `required`, isn't sent, and keeps what the record had. Its type is optional in the create, in the `run` and `request` of an action or a workflow's transition, and in OpenAPI too, so don't write the rule again in `check`. A rule for a field the form doesn't have doesn't compile. If a record can lack it, say `nullable: true`. `locked` shows it without letting it change.
- `computed` works out the fields that say `computed: true` from the loaded row. Each is a column where it's written, with its `can`, its `column` and its cell as any other. It's shown and exported, in no form, body or `Row`. With `sortable: true` it sorts the loaded page; with `sortable: "balance_minor"`, the server sorts by that name. It can't filter: the server doesn't have it.
- `filters` are the ones that aren't fields. They reach the service with the fields' own. One with a `label` has a control. One with none, `customerId: number()`, has no control: a link gives it (`/invoices?customerId=7`) or the app's code, as one value and never a range. A relation is named by its resource, so it always has one.
- `defaults` is what a new record opens with, `groups` puts fields under a legend, `heading` titles the record's page.
- `messages` has `created`, `saved`, `removed` and `conflict`.

## Related records

A relation's row brings the id and what `show` names, `customer: { id: 7, name: "Ada" }`. If your backend sends something else:

| The backend                            | The field                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| sends `customerId: 7` and nothing more | `customerId: relation(() => customers, { show: "name", load: true })`: read in batches |
| takes the id under another key         | `input: "customerId"`                                                                  |
| sends a list of them                   | `multiple: true`                                                                       |
| may send none                          | `nullable: true`                                                                       |

With `load`, the row also has the record App SDK read, typed, under the key without its id: `row.customer?.name`. It's `undefined` until it arrives. A key that isn't an id's gets `_record`: `owner_record`.

The records that point back at this one are `related`. `hasMany("orders", { foreignKey: "customerId" })` is a tab on the customer's page; `mode: RowsMode.section` puts its table under the values, `RowsMode.list` a read-only list, and `RowsMode.inline` edits the rows in the form, with the other resource's own fields. `fields` picks which and says them again where this form words them differently: `fields: { title: tickets.fields.title, status: choice(ticketStatus) }`, with `hidden` and `locked` as `lines` take them.

A row's copy of the related record may be a part of it. It is shown as it came while it has everything the screen asks for; when a column, a currency or the record's page needs more, the records are read once for the whole page. There is nothing to declare.

### Who sees a related record's name

`show` follows the `can` of the field it names. When `customers` says `name: text({ can: ({ has }) => has("customers.identity") || Hidden })`, whoever lacks that permission still sees that the order has a customer, and "Hidden" in place of the name: in the table, the record, the form's picker, the filters, the exports, the history and the import, and an agent in what it reads. No id and no other field takes its place. The link to the customer stays while the person may open it, and the list can't be sorted by a name they don't see. There's nothing to say in `orders`.

A resource's `title`, `heading` and `description` are functions, so no `can` reaches inside them. Write them with fields everyone who may open the record sees; `npx app-sdk check` warns of one that reads a field with a `can` (`protected-title`).

### What else a relation shows

`columns` adds columns read through the relation, the related resource's own fields with their words, kind and values. They go after the relation's, are read-only, and sort only when the service has `relationSort` and the related field is `sortable`. With `column: false` on the relation, they show without it. A path goes further than one relation: `columns: ["country.name"]` on an order's customer reads the customers of the page in one request and their countries in another, only while the column shows. That takes `batch: true` on their `restService` (`GET /api/countries?ids=34,973`); without it, each record is read apart.

An amount in the currency of another record names it in `currencyField`: a field beside it, a field of the record its line is in, or a path through a relation. A name that isn't there doesn't compile in `fields` and `filters`; in an inline `hasMany`, the form fails the first time it's read, and names the path.

**An amount is never shown in a currency nobody stated.** When the record lacks the currency its `currencyField` names, it is read if it can be. If it can't, people and agents get the number and "unknown currency", in the table, the record, the history, the audit log and the exports, and a new amount is refused until the currency is known. A create whose currency is a `data` field needs it in `defaults`, or a relation the form asks for.

```ts
// admin/payments.ts
import { data, defineResource, Loaded, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { choice, lines, money, number, relation, text } from "@/components/ui/fields"

import { invoices } from "./invoices"
import { orderStatus } from "./resources"

export const payments = defineResource("payments", {
  one: "Payment",
  other: "Payments",
  service: restService("/api/payments"),
  title: (row) => `Payment ${row.id}`,
  fields: {
    id: number(),
    invoice: relation(() => invoices, {
      label: "Invoice",
      show: "number",
      input: "invoiceId",
      required: true,
      columns: ["dueOn", "customer.name"],
    }),
    amount: money({ label: "Amount", required: true, currencyField: "invoice.currency" }),
  },
})

export const quotes = defineResource("quotes", {
  one: "Quote",
  other: "Quotes",
  service: restService("/api/quotes"),
  title: (row) => `Quote ${row.id}`,
  fields: {
    id: number(),
    currency: data(z.string()),
    status: choice(orderStatus, { label: "Status", required: true }),
    lines: lines(
      {
        product: text({ label: "Product", required: true }),
        price: money({ label: "Price", required: true, currencyField: "currency" }),
        discount: number({ label: "Discount %", min: 0, max: 100 }),
        reason: text({ label: "Why the discount" }),
      },
      {
        label: "Lines",
        loaded: Loaded.detail,
        column: false,
        hidden: { reason: (line) => !line.discount },
        locked: { price: (_line, { record }) => record.status === orderStatus.values.shipped },
      },
    ),
  },
})
```

A form reads the related record as the person chooses it, holds Save until it knows the currency, and keeps the amount they typed. Agents and imports store it in the same currency. An action's `input` has no relation to read through: bring the currency in the row the action runs on, or the resource fails when it's defined and says so.

**Two resources that name each other can't both be inferred**, and TypeScript says so ("implicitly has type 'any'"). Keep `relation` on one side. On the other, `hasMany` takes the key as text, and `relationTo` the key and a schema of what the row carries:

```ts
// admin/teams.ts
import { defineResource, Loaded, restService } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { group, lines, money, number, relation, relationTo, text } from "@/components/ui/fields"

export const teams = defineResource("teams", {
  one: "Team",
  other: "Teams",
  service: restService("/api/teams"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    lead: relationTo("members", z.object({ id: z.number(), name: z.string() }), {
      label: "Lead",
      show: "name",
      input: "leadId",
      nullable: true,
    }),
  },
})

export const members = defineResource("members", {
  one: "Member",
  other: "Members",
  service: restService("/api/members"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    team: relation(() => teams, { label: "Team", show: "name", input: "teamId", required: true }),
    address: group(
      { street: text({ label: "Street" }), city: text({ label: "City", required: true }) },
      { label: "Address" },
    ),
    expenses: lines(
      {
        concept: text({ label: "Concept", required: true }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        price: money({ label: "Price", required: true }),
      },
      { label: "Expenses", loaded: Loaded.detail, column: false },
    ),
  },
})
```

`group` is a record inside the record and `lines` a list of them, both stored in it. Their fields are field functions, as the record's are.

Their rules go beside the fields, by key, as the resource's `hidden` and `locked` do. Each gets the values of its own line or group, then `{ record, session }`, where `record` is the form it's in as it is now. A `required` field that a rule hides isn't asked for, as in the resource. `form: false` on the field leaves it out always, and `readOnly: true` never writes it.

A line's total goes there too. Its field says `computed: true`, and `computed` beside the fields has the function, given the line:

```ts
import { lines, money, number, text } from "@/components/ui/fields"

export const orderLines = lines(
  {
    part: text({ label: "Part", required: true }),
    quantity: number({ label: "Quantity", required: true, min: 1 }),
    price: money({ label: "Price", required: true }),
    total: money({ label: "Total", computed: true }),
  },
  { label: "Lines", computed: { total: (line) => line.quantity * line.price } },
)
```

It's in the record's page and the exports, as the resource's own `computed`, and in no form, body or row. `total: { … }` in the options of `lines` is another thing: the running sum under them in the form.

## A type you already have

With types generated from OpenAPI, or a schema you keep, call `defineResource` with the type first. A field whose value isn't the type's doesn't compile, and the keys without a field stay in the row, typed and shown nowhere:

```ts
// admin/suppliers.ts
import { defineResource, restService } from "@eskais/app-sdk"

import { money, number, text } from "@/components/ui/fields"

type Supplier = { id: number; name: string; credit: number; internalScore: number }

export const suppliers = defineResource<Supplier>()("suppliers", {
  one: "Supplier",
  other: "Suppliers",
  service: restService("/api/suppliers"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    credit: money({ label: "Credit" }),
  },
})
```

Pass `schema` too when the answer should be checked against it.

## A cell or a control of your own

`withUi` gives a field function other components. Use it for a value no field draws; for other words, `display` is enough.

To change one part, give that part over the registry's field: `withUi(money, { cell: MarginCell })` keeps the control and the filter of `money`. A field with parts of its own gives them all, over the package's:

```tsx
// components/rating-control.tsx
"use client"

import type { FieldControlProps } from "@/components/ui/field-parts"
import { Slider } from "@/components/ui/slider"

export default function RatingControl({ value, onChange, name, disabled }: FieldControlProps<number>) {
  return (
    <Slider
      name={name}
      min={0}
      max={5}
      value={value ?? 0}
      disabled={disabled}
      onValueChange={(next) => onChange(typeof next === "number" ? next : next[0])}
    />
  )
}
```

```tsx
// components/rating-field.tsx
import { numberField, withUi } from "@eskais/app-sdk"

import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { Meter } from "@/components/ui/meter"

function RatingCell({ value, column }: FieldCellProps<number>) {
  return <Meter aria-label={column.label} value={value} max={5} />
}

export const rating = withUi(numberField, {
  cell: RatingCell,
  control: lazyControl(() => import("./rating-control")),
})
```

`rating({ label: "Rating" })` is then a field like the others. The functions of `@eskais/app-sdk` (`textField`, `numberField`, `moneyField`…) are the same fields without components, for a program that shows nothing: a block given one doesn't compile.
