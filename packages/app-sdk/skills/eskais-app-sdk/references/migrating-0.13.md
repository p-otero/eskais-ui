# Migrating App SDK to 0.13

0.13 declares a resource by one list of fields, shows on a screen only what the app asks for, gives every check one answer, a `Decision`, makes `defineApp` the one app object without React that the `DataLayer`, the tests and agents act through, puts who may in one `can` over a JSON contract any backend serves, leaves approvals to the backend, and trims the testing entry to one browser runner. Nothing accepts an old name any more.

1. Update `@eskais/app-sdk` and every `resource-*`, `nav-*` and `server-data` item together: the blocks of one version don't fit the package of another.
2. Run `npx app-sdk migrate` (`pnpm exec`, `bunx`) from the project's root. It rewrites the app's files and the blocks copied into it, type-checks with the project's TypeScript, fixes what the type check finds, and lists what is left to finish by hand as `file:line`. It exits with 1 while a place is left, a permission or anything else, and with 0 once none is: a second run after you finish them says so. What it converted and asks you to look at (`REVIEW(app-sdk migrate)`) is listed apart and doesn't count. A place you decide to leave as it is needs no work and no deleted comment: write `// migrate: kept` right under it, with why if you like, and it no longer counts. `--check` lists the files it would rewrite and changes nothing; a folder or file after it narrows the run (`npx app-sdk migrate src components/ui`).
3. Run the formatter on the rewritten files, then the type check and `npx app-sdk check`.

The package's catalog keys, agent action names, URLs, saved views, drafts, settings, cookies and what the services send and read don't change, but for the spaces at the ends of a text: a `text` a person types goes without them, also where 0.12's schema had no `.trim()`. `migrate` doesn't mark each one; write `trim: false` on a text whose spaces count. An `ActionRefusedError`'s message keeps its sentence and its `[refused:<action>]` or `[unavailable:<action>]` tag.

## Resources: one list of fields

0.12 said a field up to five times: in the schema, `columns`, `fields`, `filters` and the catalog. Now it's one line of `fields`, with the function for what it holds, and its type, its check, its cell, its control, its filter and its words come from there.

0.12:

```text
const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  total: z.number().min(0),
  status: z.enum(OrderStatus),
  placedAt: z.iso.datetime(),
})
export type Order = z.infer<typeof order>

export const orders = defineResource<Order>()({
  key: "orders",
  schema: order,
  service: restService<Order, number>("/api/orders"),
  title: (row) => row.number,
  relations: { customer: belongsTo(() => customers, { key: "customerId" }) },
  columns: [
    { key: "number", sortable: true },
    { key: "customer.name" },
    { key: "total", as: ColumnKind.currency, currency: "EUR", minorUnits: true },
    { key: "status", as: ColumnKind.status, tones: { paid: Tone.success } },
    { key: "placedAt", as: ColumnKind.relativeTime },
  ],
  fields: [{ key: "customerId" }, { key: "total" }, { key: "status" }],
  filters: [{ key: "status", as: FilterKind.multiSelect }],
})
// and in messages/en.json: resources.orders.one, .other, .fields.*, .values.status.*
```

0.13:

```ts
// admin/one-field.ts
import { defineApp, defineResource, defineValues, Filter, MoneyUnits, restService, type Row } from "@eskais/app-sdk"

import { choice, datetime, money, number, relation, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { customers } from "./resources"

export const parcelStatus = defineValues({ pending: "Pending", paid: { label: "Paid", tone: Tone.success } })

export const parcels = defineResource("parcels", {
  one: "Parcel",
  other: "Parcels",
  service: restService("/api/parcels"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true, sortable: true }),
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", required: true }),
    total: money({ label: "Total", required: true, min: 0 }),
    status: choice(parcelStatus, { label: "Status", required: true, filter: Filter.multiple }),
    placedAt: datetime({ label: "Placed", relative: true, readOnly: true }),
  },
})
export type Parcel = Row<typeof parcels>

export const app = defineApp({ resources: [parcels, customers], money: { currency: "EUR", units: MoneyUnits.minor } })
```

`npx app-sdk migrate` writes this from what it can read: the schema, the lists, the relations and the English catalog. What it can't say for sure it leaves as a comment beside the field and in its list. Look at twelve things after it:

- **`relation`.** 0.12 kept the id on the row and read the rest. `load: true` keeps that. When the backend sends the related record in the row, drop `load`, and name the key a save sends with `input`.
- **`show`.** `migrate` guesses the field people read when no column said it.
- **Money.** `defineApp({ money })` has no default. Say whether the backend sends cents. `useFormat().currency(amount)` and `format(locale).currency(amount)` read the amount in those units, where 0.12 read whole ones: with `MoneyUnits.minor`, `currency(order.total / 100)` compiles and says a hundredth of it. In an app that keeps cents `migrate` writes that one as `currency(order.total)`, writes the other calls that didn't say their units as `currency(amount, { minorUnits: false })`, and leaves a `REVIEW` comment in a call on a formatter it can't follow. It does so while no `defineApp` says `money`, so run it before you write that by hand. The options are the second argument when the currency is the app's, `currency(amount, { maximumFractionDigits: 0 })`: a currency given as `undefined`, `null` or `""` is a record's that doesn't say one, and the amount says so, where 0.12 took the app's. `migrate` takes out the `undefined` written to reach the options; look yourself at each `currency(row.total, row.currency)` whose record may have none.
- **Permissions.** A `can`, `hidden` or `readOnly` with no place in the new form is marked `PERMISSION TO REVIEW` and listed last.
- **The `can` of a related record's column.** A permission has one place, the field that has the value. `{ key: "customer.email", can }` in the orders' columns goes in `customers.fields.email`, and `relation(() => customers, { columns: ["email"] })` follows it in tables, records, exports and what an agent reads. The mark names the field and its file, with the line to write.
- **Lists that may be empty.** `required: true` on a list asks a create to send it, empty or not; `min` and `max` say how many it holds. `migrate` writes `z.array(line)` as `required: true` and `z.array(line).min(1)` as `required: true, min: 1`.
- **The schema.** `fields` don't check what the backend answers. They type the record, and check what a person or an agent sends. 0.12's definitions didn't check the answers either, but a service of your own may have, with `order.parse(raw)`, and an answer it refused was a clear error instead of a wrong screen. So `migrate` takes the schema out, writes its type as `Row<typeof orders>` and takes the type out of the service's call only when nothing else reads the schema and it does nothing a field can't say (a `refine`, a `transform`). Otherwise it stays, with a comment that names who reads it. A service that checks its answers is a good reason to keep it: answer the comment with `// migrate: kept` then.
- **Lists of records nothing showed.** `lines: z.array(line)` in the schema and in no column or field is `lines({ … }, { column: false })` now, with `loaded: Loaded.detail` when it was optional, and the record's page shows it. A `REVIEW` comment says so: give its amounts `money`, or write `data(…)` to keep it out of sight. One whose records hold more than plain values stays `data(…)`.
- **A text that may be empty.** In an action's input, 0.12's `z.string()` refused a text nobody had typed and took one that was typed and deleted, or that the form opened with. `required: true` refuses both. Where `defaults` opens the field with a text, `migrate` leaves `required` out, which keeps that; where nothing opens it, it writes `required: true` and a `REVIEW` comment, since an emptied text is refused now. Where it can't read the `defaults`, it leaves `required` out and says so.
- **Words.** A label, a value's words and an action's label move from the catalog into the definition. In an app with one language they leave the catalog too, unless a string still names them. With several, the catalog keeps them, since it words the others. An export or a helper nothing uses after that is named and stays: delete it once you've checked that no file outside the ones it read needs it.
- **The `can` of the field a relation shows.** 0.12 ignored it: whoever saw an order read its customer's name, even when the customers' own `name` had a `can`. Now `relation(() => customers, { show: "name" })` follows the `can` of `customers.fields.name`, and whoever may not see the name reads that it's hidden, never the id, in lists, exports, pickers, the history and what an agent reads. The form still sends the id. `historyWords(resource, { …, session })` needs the session for it: a call without one words every protected name as hidden. `app-sdk check` lists as `protected-title` a `title`, `heading` or `description` that reads a protected field. `migrate` converts the relation as it was and lists it with the permissions to review: keep it, or `show` a field everyone may see.
- **Rules of a line's field.** 0.12 never gave them the record: `hidden: (line, { row }) => row?.paid === true` and `readOnly: (row) => row?.paid === true` always read `undefined`, so they never applied. They get it now, as `(line, { record }) => …`, and start to. `migrate` converts each one, leaves a `REVIEW(app-sdk migrate)` comment above its field and lists them apart. Check that you want the rule, then delete the comment.

It leaves these to you, since each is a choice. They're in order of how much they take out of an app:

1. `msg("orders.shipped")` and its catalog entry, as `defineWords` beside the screen that says it.
2. Fields nothing reads, such as `updated_by` in a resource with no history: take them out.
3. An action's input that repeats a field of the resource: `input: { role: team.fields.role }`.
4. A `check` that still asks `typeof values.amount === "number"`: a required field's value is typed there.
5. Actions that create, edit and delete a record: the resource's own `create`, `update` and `remove`, with their `can`. An agent then uses the resource's tools, and a conflict opens the resource's own notice.
6. Pages of your own over one record: `ResourceScreen`, with `heading`, `subtitle` and `detail`.

| 0.12                                                                                                                       | 0.13                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `defineResource<Order>()({ key: "orders", schema, … })`                                                                    | `defineResource("orders", { fields, … })`; `defineResource<Order>()("orders", …)` checks the fields against a type you already have                                                        |
| `z.infer<typeof order>`                                                                                                    | `Row<typeof orders>`, `CreateInput<typeof orders>`, `UpdateInput<typeof orders>`, `ListFilter<typeof orders>`                                                                              |
| `label: { one, other }`, `resources.orders.one` in the catalog                                                             | `one`, `other`                                                                                                                                                                             |
| `id: (row) => row.code`                                                                                                    | `id: "code"`, one of the fields; a function only for an id made of several                                                                                                                 |
| `memoryService(schema, { rows })` in a resource                                                                            | `memoryService({ rows })`: its fields say what a row holds, and a row they don't take fails to compile. A schema first still works outside a resource                                      |
| `label: { gender, create }`                                                                                                | `resources.orders.gender` and `.create` in the locale's `messages`                                                                                                                         |
| `columns`, `fields` and `filters` as lists                                                                                 | one record, `fields`; its order is the list's, the form's and the record's                                                                                                                 |
| a schema key with no column, field or filter                                                                               | `data(schema)`, or `data<Type>()` for one nothing has to check                                                                                                                             |
| `id: z.number()` in the schema                                                                                             | `id: number()`, or `text()` for a text id: read, never written, and in no column or form until it says a `label` or a `column`                                                             |
| a key left out of `columns`, or hidden at first                                                                            | `column: false`, `column: Column.optional`                                                                                                                                                 |
| a key left out of the form's `fields`                                                                                      | `readOnly: true` when the backend sets it, `form: false` when another screen does                                                                                                          |
| a filter with no column                                                                                                    | the resource's `filters: { overdue: flag({ label: "Overdue" }) }`                                                                                                                          |
| `{ key: "balance", value: (row) => … }` in `columns`                                                                       | the field `balance: money({ label: "Balance", computed: true, sortable: true })` where the column goes, and the resource's `computed: { balance: (row) => … }`                             |
| `createSchema`, `updateSchema`                                                                                             | `required`, `only: Stage.create` or `only: Stage.update` on the field                                                                                                                      |
| a schema's `.refine` over several fields                                                                                   | the resource's `check: (values) => ({ endsOn: "…" })`                                                                                                                                      |
| `.min()`, `.max()`, `.regex()` on one value                                                                                | the field's `min`, `max`, `minLength`, `maxLength`, `validate`, or `schema` for the rest                                                                                                   |
| `z.string().trim()`, and `.trim().min(1)` for a name that isn't only spaces                                                | nothing, and `required: true`: a `text` is sent without the spaces at its ends. `trim: false` where they count. `migrate` writes it; a password keeps its schema, since it's never trimmed |
| `only: FormStage.create`, `FormStage.edit`                                                                                 | `only: Stage.create`, `Stage.update`                                                                                                                                                       |
| `hidden: (values) => …` on a field                                                                                         | the resource's `hidden: { note: (values) => … }`; `locked` in the same way                                                                                                                 |
| `check` or `.refine` asking for a field only while it shows                                                                | `required: true` on the field: it's asked for while `hidden` shows it, and only then                                                                                                       |
| `group`, `label` and `description` of a form's group                                                                       | the resource's `groups: [{ id, label, fields: ["street", "city"] }]`                                                                                                                       |
| `form: { submit: { create, edit } }`                                                                                       | `submit: { create, update }`                                                                                                                                                               |
| `form: { success: { create, edit } }`                                                                                      | `messages: { created: (row) => …, saved: (row) => … }`                                                                                                                                     |
| `can: (action, row) => …`                                                                                                  | `can: { update: ({ row, has }) => …, remove: … }`: an answer by verb, and a verb left out is allowed                                                                                       |
| `can: ({ has }) => has(Permission.x)` on a column or a field                                                               | `can: ({ has }) => has(Permission.x) \|\| Hidden` on the field: a refused value is left out, as `false` did                                                                                |
| `defaultSort` by the server's name                                                                                         | by the field's key; `sortable: "placed_at"` is the name the server takes                                                                                                                   |
| `defineValues(OrderStatus, { messages, labels, tones })`, and its `as const` object                                        | `defineValues({ paid: { label: "Paid", tone: Tone.success } })`: `orderStatus.values.paid`, `.label()`, `.options()`, `.parse()`                                                           |
| `defineSettings({ schema, defaults })`                                                                                     | `defineSettings({ label, fields, defaults })`                                                                                                                                              |
| an action's or a transition's `input: z.object({ … })` and its `fields`                                                    | `input: { amount: money({ label: "Amount", required: true }) }`, with `defaults`, `check` and `hidden` beside it                                                                           |
| `validate: matches("password")`, `matches("password", msg("auth.differ"))` on a repeated value, with `transient: true`     | `text({ matches: "password" })`, `text({ matches: { field: "password", message: words.differ } })`, without `transient`                                                                    |
| an action's `input` that is a list or one value                                                                            | a field: `input: { tags: … }`, and `request: { path, body: (input) => input.tags }` to send it alone                                                                                       |
| `FieldDef` in `ResourceForm`'s `fields`, with any option of a field                                                        | `{ key, label, description, placeholder }`: what this form calls it; the rest is said on the field                                                                                         |
| `assignee.filter()`, `assignee.column()`                                                                                   | `relation(…, { filter: { tokens: assigneeTokens }, column: { empty: unassigned } })`                                                                                                       |
| `ComputedColumnDef`, `FilterDef`, `FieldGroup`, `ResourceLabel`, `DefineResourceOptions`, `ActionFieldDef`, `ActionFields` | gone with the lists they typed                                                                                                                                                             |
| `seriesScopeField(…)`                                                                                                      | `scope: choice(seriesScopes, { control: ChoiceControl.radio, offered: […] })`, `seriesScopes` from `@eskais/app-sdk/features`                                                              |
| `input.reason` in a transition's `run` or `request`, over a field its `hidden` has a rule for                              | optional: `input.reason ?? null`, since the rule may have left it out                                                                                                                      |
| `fmt.currency(order.total / 100)` with `useFormat()`, in an app whose `units` are `minor`                                  | `fmt.currency(order.total)`: the hook reads the app's `units`, and a call's own `minorUnits` wins                                                                                          |
| `currency` in `defineLocale`, `fromNextIntl`, `fromI18next` and `fromIntl`                                                 | `defineApp({ money: { currency, units } })`, or the field's own `currency`                                                                                                                 |

A schema for an action's `input` and for settings is gone, with no alias.

### Each old kind

| `as:` in 0.12, or the relation                                                          | The field                                                                                                                                       |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                                                                                  | `text()`                                                                                                                                        |
| `textarea`, `markdown`, `email`, `password`, `link`                                     | `text({ format })`: `TextFormat.multiline`, `.markdown`, `.email`, `.password`, `.url`                                                          |
| `number`                                                                                | `number()`                                                                                                                                      |
| `currency`, with `currency`, `minorUnits`                                               | `money()`; the app's `money` says both, and `currency`, `currencyField` or `units` a field that differs                                         |
| `date`, `datetime`, `time`, `duration`, `color`, `tags`                                 | the function of that name                                                                                                                       |
| `relativeTime`                                                                          | `datetime({ relative: true })`                                                                                                                  |
| `status`, `badge`, `select`, `radio`, `multiSelect`                                     | `choice(values)`, with `look: ChoiceLook.badge`, `control: ChoiceControl.radio`, `multiple: true`                                               |
| `boolean`, `switch`, `checkbox`                                                         | `flag()`, with `control: FlagControl.checkbox`                                                                                                  |
| `file`, `image`, `avatar`                                                               | `file({ upload })`, `image({ upload })`, `image({ look: ImageLook.avatar })`                                                                    |
| `recurrence`                                                                            | `recurrence()`                                                                                                                                  |
| `dateRange`, `numberRange` filters                                                      | `filter: true` on the date, number or money: it's always a range                                                                                |
| `multiSelect` filter                                                                    | `filter: Filter.multiple`                                                                                                                       |
| `belongsTo(() => customers, { key: "customerId" })`                                     | `relation(() => customers, { show: "name", input: "customerId" })`                                                                              |
| `manyToMany(() => tags)`                                                                | `relation(() => tags, { show: "name", multiple: true })`                                                                                        |
| `embeds(z.array(line))`, `embeds(address)`                                              | `lines({ … })`, `group({ … })`                                                                                                                  |
| a column of `embeds` with a `cell` over the line, `{ key: "total", cell: (line) => … }` | `total: money({ computed: true })` in `lines({ … }, { computed: { total: (line) => … } })`                                                      |
| `belongsTo` over a bare id, `customerId: 7`                                             | `customerId: relation(() => customers, { show: "name", load: true })`                                                                           |
| a column `{ key: "customer.country.name" }`                                             | `columns: ["country.name"]` on the relation                                                                                                     |
| `snapshot: ["name"]` on a relation                                                      | nothing: the row's copy is used while it has what is asked for                                                                                  |
| a child's `hidden: (values) => …`, `readOnly: (row, { values }) => …`                   | `lines(fields, { hidden: { reason: (line) => … }, locked: { price: (line, { record }) => … } })`, and the same in `group`                       |
| a child's `hidden: true`                                                                | `form: false` on it                                                                                                                             |
| a child's `readOnly: true`, still shown                                                 | `locked: { price: () => true }` beside the fields                                                                                               |
| a line's `currency: (row, record) => record.currency`                                   | `currencyField: "currency"`                                                                                                                     |
| `currency: (row) => row.invoice?.currency`                                              | `currencyField: "invoice.currency"`                                                                                                             |
| an inline `hasMany` field's `fields`                                                    | `fields`, `hidden` and `locked` in `hasMany`                                                                                                    |
| `hasMany("orders", { foreignKey })` in `relations`                                      | the same, in `related`                                                                                                                          |
| a column's `cell` or `render`, a field's `control`                                      | `withUi(money, { cell: MarginCell })` over the registry's field, which keeps the rest; a field function of your own with `withUi` (`fields.md`) |

`fields.md` has every option of each function, and `mistakes.md` what the compiler says when one is wrong.

## Words: beside what they name

The app's words left the catalog: a label is written where its field, action or resource is declared, a screen's sentences in `defineWords`, and another language is a `translate` of each definition, which the compiler checks (`i18n-and-formatting.md`). The package's own words stay a catalog, and so do an app's JSON catalogs read with `msg("…")` or `t("…")`: nothing makes you move them.

| 0.12                                                                 | 0.13                                                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `resources.orders.fields.total` in `messages/en.json`                | `label: "Total"` on the field                                                            |
| `resources.orders.values.status.paid`                                | the value's `label` in `defineValues`                                                    |
| `resources.orders.actions.refund`                                    | the action's `label: "Refund"`                                                           |
| `msg("orders.overTotal")` and its key                                | the sentence, or `words.overTotal` from `defineWords("orders-screen", { … })`            |
| the same keys in `messages/es.json`                                  | `translate(orders, "es", { one, other, fields })`, `translate(orderStatus, "es", { … })` |
| `defineLocale("es", { base: es, messages })` for the app's own words | `defineLocale("es", { base: es, words: { orders: () => import("./es/orders") } })`       |

## Decisions

A check answers a `Decision`: `{ kind: DecisionKind.allowed }`, `{ kind: DecisionKind.denied, code, reason, rule? }` or `{ kind: DecisionKind.needsApproval, requirements, reason }`, the last only for an agent's step its person hasn't confirmed yet. `code` is a `RefusalKind`: `refused` (a `can` or the server said no), `unavailable` (the state doesn't offer it, or `can` answered `Hidden`) or `declined` (a person said no). `reason` is the sentence in the app's language and `rule` what decided: `<action>:can`, `<resource>:can`, or `server` for a 403. A `can` answers `true`, `false`, the backend's `{ allowed, reason }` or `Hidden`; the SDK turns it into a decision.

| 0.12                                                                                                                            | 0.13                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `Allowed`                                                                                                                       | `DecisionAnswer` (what a `can` returns); a check answers `Decision`                                                                    |
| `Refusal`                                                                                                                       | `DeniedDecision`                                                                                                                       |
| `answer === true`                                                                                                               | `decision.kind === DecisionKind.allowed`                                                                                               |
| `refuse(reason)`                                                                                                                | `{ kind: DecisionKind.denied, code: RefusalKind.refused, reason }`                                                                     |
| `isRefusal(value)`                                                                                                              | `decision.kind !== DecisionKind.allowed`, or on any value `(decisionOf(value)?.kind ?? DecisionKind.allowed) !== DecisionKind.allowed` |
| `refusalReason(answer)`                                                                                                         | `answer.kind === DecisionKind.allowed ? undefined : answer.reason`                                                                     |
| `toAllowed(answer, fallback)`                                                                                                   | `toDecision(answer, fallback)`                                                                                                         |
| `firstRefusal(...answers)`                                                                                                      | `combine(...decisions)`                                                                                                                |
| `RefusalKind` (`refused`, `unavailable`)                                                                                        | `RefusalKind`, plus `declined`                                                                                                         |
| `AppActionRefusedError` (`kind`, `text`, `reason`, `refusal`)                                                                   | `ActionRefusedError` (`decision`; `message` keeps the sentence and the tag)                                                            |
| `error.kind`, `error.refusal`, `ActionRefusalDetail`                                                                            | `error.decision.code`, `error.decision`, `Decision`                                                                                    |
| `refusedError(action, why)`, `unavailableError(action, why)`                                                                    | `new ActionRefusedError(action, { kind: DecisionKind.denied, code, reason })`                                                          |
| `ApprovalRefusedError` with `RefusalCause.approvalPending`                                                                      | a run's result `{ ok: false, reason: ActionFailure.pending, message }`: the backend answered 202                                       |
| `ApprovalRefusedError` with `RefusalCause.approvalRejected`                                                                     | the backend's 403 after the approval: `ActionRefusedError`, `denied` with its sentence                                                 |
| `isApprovalRefusal(error)`, `approvalRefusalOf(body)`, `pendingRefusal`, `rejectedRefusal`                                      | `result.reason === ActionFailure.pending` on a run's result, `decisionOf(body)`                                                        |
| `allowed` on the state of `useAction`, `useActionForm`, `useSettings`, `useResourceHistory`, `useThread` and a workflow's steps | `decision`                                                                                                                             |
| a refusal by a rule worded as `unavailable` by the action controller                                                            | `refused` (behaviour)                                                                                                                  |
| `lookup(undefined, key)` for a package key, with no app locale                                                                  | `undefined`: pass the locale (`lookup(locale, key)`), or read the text through `useText`                                               |

A button that a check disables:

```diff
-<Button disabled={markPaid.allowed !== true} tooltip={refusalReason(markPaid.allowed)} onClick={() => void markPaid.run()} />
+<Button {...markPaid.props} />
```

The same button as a whole file, after `migrate`:

```tsx
// admin/mark-paid-button.tsx
"use client"

import { useAction, useLocalized } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

import { markOrderPaid } from "./actions"
import type { Order } from "./resources"

export function MarkPaidButton({ order }: { order: Order }) {
  const action = useLocalized(markOrderPaid)
  const markPaid = useAction(markOrderPaid, { on: order })
  return <Button {...markPaid.props}>{action.label}</Button>
}
```

## The app

`defineApp` has no React and every key is optional: `defineApp()` is an open app. It holds the resources and actions, the languages, the permission names the backend sends, how to read the signed-in person (`me`) and the audit log, so the `DataLayer` and `createAppTest` take the app and a user instead of each piece, and `app.as(user)` acts as someone anywhere: `check(what, { on })` answers a `Decision` at once, over rows, and `run(what, { on, input })` runs over rows or ids, through the app's audit.

| 0.12                                                                         | 0.13                                                                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `<DataLayer session={session} approvals={approvals}>`                        | `<DataLayer app={app} user={user}>`, or `<DataLayer app={app}>`, which reads `app.me()`                    |
| `<DataLayer locales={appLocales}>`                                           | `<DataLayer app={app}>`, with `locales` in `defineApp`                                                     |
| `defineLocales({ locales, default, detect, persist, onChange })`             | `defineApp({ locales, localeChoice: { detect, persist, onChange } })`, the default first; `app.locales`    |
| `defineApp({ nav, i18n })`                                                   | `defineApp({ locales })`; the nav goes where it's drawn                                                    |
| `navPage(app, options)`                                                      | `navPage(nav, { app, ...options })`                                                                        |
| `checkApp(app)` reading `app.nav`                                            | `checkApp(app, { nav })`; `app-sdk check` reads a `nav` the app module exports                             |
| `test.with({ session })`                                                     | `test.as(user, { agent, tenant })`                                                                         |
| `createSession({ user, token })`, a service's `headers` with `authorization` | `defineApp({ token })` in the browser (`me({ token })` gets it too), `app.as(user, { token })` on a server |

`migrate` drops a `DataLayer`'s `session` and `approvals` with a note: who is signed in comes from `user` or the app's `me`, and approvals are the backend's. It lists `defineLocales`, `locales`, `nav`, `i18n`, `navPage(app, …)`, `with` and a spread into a `DataLayer`. The bearer token has one place per side: a service's `headers` never send `Authorization`, with a token or without one; the app's `token` does. Define the app once at module scope and render `<DataLayer app={app} user={user}>`; an app built during render works, but its pieces are new on every render.

## Who may: one `can`

Who may do what is one `can` on each piece, over a JSON contract any backend serves (`backend-contract.md`, `permissions-and-nav.md`):

- `GET /me` answers `{ permissions: string[] }`: the names the person holds. The app declares the ones it uses as an `as const` object, and every `can` gets `has` over them.
- A row may carry `can: Record<actionKey, { allowed: boolean, reason?: string }>`: what the backend decided for that row, with its sentence. An action reads it as `({ row }) => row?.can?.refund`.

A `can` answers:

| `can` returns                | Result                                                                     |
| ---------------------------- | -------------------------------------------------------------------------- |
| `true`                       | allowed                                                                    |
| `false`                      | denied, with the catalog's `notAllowed` sentence (translated, overridable) |
| `{ allowed: false, reason }` | denied with that reason: the backend's shape, `Capability`                 |
| `Hidden`                     | the control isn't rendered                                                 |

`admin/permissions.ts` declares the names and registers them, as in `permissions-and-nav.md`:

```text
export const Permission = { ordersExport: "orders.export", ordersRefund: "orders.refund", customersBlock: "customers.block" } as const

declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof Permission
    user: Me
  }
}
```

```ts
// admin/migrated-app.ts
import { ActionScope, defineAction, defineApp, Hidden } from "@eskais/app-sdk"

import { money } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

import { api } from "./api"
import { Permission } from "./permissions"
import { orders } from "./refund"
import { customers } from "./resources"

export const app = defineApp({
  resources: [orders, customers],
  permissions: Permission,
  me: () => api.me(), // { permissions: string[] }
})

export const exportOrders = defineAction(orders, {
  id: "orders.export",
  label: "Export",
  scope: ActionScope.global,
  can: ({ has }) => has(Permission.ordersExport), // false: off, with the reason
  run: () => api.exportOrders(),
})

export const blockCustomer = defineAction(customers, {
  id: "customers.block",
  label: "Block",
  can: ({ has }) => has(Permission.customersBlock) || Hidden, // not rendered
  confirm: { tone: Tone.destructive },
  run: (row) => api.block(row.id),
})

export const refund = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  can: ({ row }) => row?.can?.refund, // the backend decided: { allowed, reason }
  input: { amount: money({ label: "Amount", required: true, min: 1 }) },
  error: { overTotal: "More than the order's total." },
  run: (row, input) => api.refund(row.id, input),
})
```

With `Register`, `has("orders.exprt")` fails to compile, and `can` gets the user typed. A name the backend sends that the app doesn't declare is never held. A row action checked with no row (a header button, ⌘K, a select-all) gets `row: undefined`, so read the row's answer as `row?.can?.refund`: the contract makes it optional too. A 403 stays a denied decision with the server's sentence, wherever it comes from.

`can` blocks: what it refuses is never sent, from a press, an agent, `app.as(user).run`, a workflow transition, a board's move, an update or a remove, cached row or id ("Who may: `can`" in `references/permissions-and-nav.md`). An update or remove of a row the cache doesn't hold reads it first when the resource has a `can`. A 403 or 409 refreshes the rows the screen holds.

Approvals live in the backend. A call that waits for a person answers 202 with a `reason`; `run` resolves `{ ok: false, reason: ActionFailure.pending, message }`, which a `switch` over the result handles and a warning notice shows with the reason, and the audit records `pending` ("Waiting for approval"). The package's REST services turn a 202 into that result themselves; a `run` of your own throws `new PendingError(reason)`.

An action takes its resource first, and its `run` and `undo` get what it runs on: `run(row, input, context)`, `run(input, context)` for a global one, and a `defineBulkAction`'s `each(row, …)` or `batch(rows, …)`, never an `ActionTarget`. A global action with no resource is `defineAction({ id, run: (input, context) => … })`, and a row action before the app has resources names its row type, `defineAction<Order>()({ id, run: (row, input) => … })`, or takes the row's schema in place of the resource, `defineAction(orderSchema, { id, run: (row, input) => … })`.

| 0.12, or a pre-release of 0.13                                                                                                                                                                   | 0.13                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `definePermissions({ operations, uses, roles, grants, rules })`                                                                                                                                  | `defineApp({ permissions: Permission, me: () => api.me() })`, `Permission` an `as const` object of the names `GET /me` sends, and a `can` on each piece                                                                                                          |
| `hasRole(…)`, `grants`, `uses`, `GrantScope`, roles                                                                                                                                              | the backend sends a role's permissions in `GET /me`: `can: ({ has }) => has(Permission.ordersRefund)`                                                                                                                                                            |
| `interface Register { permissions }` over operations, `RegisteredOperation`, `OperationOf`                                                                                                       | `interface Register { permissions: typeof Permission; user: Me }`                                                                                                                                                                                                |
| `requires: "orders.refund"` on an action, `requires` (`ResourceRequires`) on a resource                                                                                                          | the action's `can: ({ has }) => has(Permission.ordersRefund)`; the resource's `can: { update: ({ row, has, user }) => … }`                                                                                                                                       |
| `requires` on a column, field, export column, nav item, command, workflow transition, board `move` or assignee                                                                                   | that piece's `can: ({ has, user }) => …`; a transition's also gets the `row`, and a nav item's may be a `ResourceAction`                                                                                                                                         |
| `defineCapability({ check })`, `useCapability`, `capabilities` on an action or a transition                                                                                                      | its `can`: `{ allowed: false, reason }` turns the control off with the reason                                                                                                                                                                                    |
| `visible` on an action or a command                                                                                                                                                              | `can` answering `Hidden`: `has(Permission.customersBlock) \|\| Hidden`                                                                                                                                                                                           |
| a workflow's `when` guard                                                                                                                                                                        | the transition's `can: ({ row }) => …`                                                                                                                                                                                                                           |
| `session.can(use, subject, context)`, `PermissionTarget`, `ViewUse`, `SettingsAction`                                                                                                            | `session.has(Permission.x)`, or the piece's `can`; a view's `canShare` (anyone by default)                                                                                                                                                                       |
| `allows(session, op, target)`, `permitted(items, session, resource)`                                                                                                                             | `app.as(user).check(target, { on })`, a `Decision` at once; filter with it                                                                                                                                                                                       |
| `usePermission(operation, target)`, a `Decision`                                                                                                                                                 | `usePermission(name)`, a boolean; `useAction(action, { on }).decision` for a target                                                                                                                                                                              |
| `permissions.session({ user, claims })`, `usePermissionSession`, `nextPermissionSession`, `sessionPayload`, `SessionPayload`                                                                     | `<DataLayer app>`, which reads `app.me()`, or `<DataLayer app user>` with the user from the server; `app.as(user)` on the server                                                                                                                                 |
| `defineApprovals({ rules, store, expiresIn })`, `ApprovalRule`, `ApprovalSource`, `restApprovals`, `useApprovals`, `useApprovalDecision`, `approvalsKey`, `canGate`                              | the backend: a call that waits answers 202 with `{ reason }`, and `run` resolves `{ ok: false, reason: ActionFailure.pending, message }`                                                                                                                         |
| the `resource-approvals` item, `ResourceApprovals`                                                                                                                                               | gone: the approval inbox is the backend's screen; a 202 shows in the action's toast                                                                                                                                                                              |
| a `run` of your own that waits for a person                                                                                                                                                      | `throw new PendingError(reason)`                                                                                                                                                                                                                                 |
| `ActionFailure.needsApproval` and its `ticket`, `ApprovalTicket`, `Requirement.by`                                                                                                               | `ActionFailure.pending` and its `message`                                                                                                                                                                                                                        |
| `AuditOutcome.awaitingApproval`, `approved`, an audit entry's `approval`                                                                                                                         | `AuditOutcome.pending`, which reads "Waiting for approval"                                                                                                                                                                                                       |
| `useBetterAuthSession(state, options)`, `betterAuthStoreSession(store, options)`                                                                                                                 | `useBetterAuthUser(authClient.useSession(), Permission, options)` or `betterAuthUser(data, Permission, options)`: the user with the `permissions` its roles grant, for `<DataLayer user>`; `betterAuthSession` and `betterAuthServerSession` stay for the server |
| `GovernanceLabels`' approval inbox labels (`approvals`, `approvalsEmpty`, `approve`, `reject`, `approveItem`, `rejectItem`, `requestedBy`, `expires`, `status`, `approvalReason`, `notApprover`) | gone with `resource-approvals`; delete their keys from your catalogs                                                                                                                                                                                             |
| a row action before the app has resources                                                                                                                                                        | `defineAction<Order>()({ id, run: (row, input) => … })`, or the row's schema: `defineAction(orderSchema, { … })`                                                                                                                                                 |
| `defineAction({ resource: orders, … })`, `defineBulkAction({ resource: orders, … })`                                                                                                             | `defineAction(orders, { … })`, `defineBulkAction(orders, { … })` (rewritten by `migrate`)                                                                                                                                                                        |
| an action's `run(target, input, context)` over an `ActionTarget`, and `undo` the same                                                                                                            | `run(row, input, context)`, `run(rows, input, context)` or `run(input, context)`, as above                                                                                                                                                                       |
| a global action written with a row type of `undefined`                                                                                                                                           | `defineAction({ id, run: (input, context) => … })`, or `defineAction(orders, { id, scope: ActionScope.global, run })`                                                                                                                                            |
| `invalidates: [orders]`, and another query invalidated by hand in `onDone`                                                                                                                       | `invalidates: [orders, ["reports", "totals"]]`: resources and query keys                                                                                                                                                                                         |
| `app.as(user).check(what, { on: id })`, a `Promise` (pre-release)                                                                                                                                | `check` takes rows and answers at once; `run(what, { on: id })` still reads the rows of ids                                                                                                                                                                      |
| `mutationOptionsOf` rejecting with a `ServiceFailure` (pre-release)                                                                                                                              | an `ActionMutationError<E>`, a `ServiceFailure` with the run's `reason` (the action's own error keys among them) and `failure`                                                                                                                                   |
| `defineApp({ roles, rules })`, `allow`, `deny`, `approve`, `RuleVerb`, `RuleEffect`, `CheckedEffect`, `Rule`, `app.rules` (pre-release)                                                          | a `can` on the action or the resource                                                                                                                                                                                                                            |
| `when` conditions (`{ state: "paid" }`, `"customer.blocked"`, `"input.amount": { $gte: 500 }`, `"state.since"`), relation paths, `field()`, `unresolved` (pre-release)                           | the backend: it sends its answer on each row and refuses the call, and `can` passes it on, `can: ({ row }) => row?.can?.refund`; a test on the input goes in its schema (`z.number().max(500)`) or the server. Don't rewrite a rule as a test in `can`           |
| `approve(action, { when, by, because })`, `defineApp({ approvals })`, `app.approvals`, `memoryApprovalStore` (pre-release)                                                                       | the backend's 202                                                                                                                                                                                                                                                |
| `defineApp({ session })`, `openSession` (pre-release)                                                                                                                                            | `defineApp({ me })` or `<DataLayer app user>`; `createSession({ user, permissions })` where a session is needed                                                                                                                                                  |
| `defineApp({ permissions: (user) => names })` (pre-release)                                                                                                                                      | `permissions: Permission`; the names held come from `user.permissions`                                                                                                                                                                                           |
| `rule: "requires:<name>"`, `rule: "unpermitted"` (pre-release)                                                                                                                                   | `rule: "<action>:can"` or `"<resource>:can"`; a piece without `can` is allowed, and the server decides                                                                                                                                                           |
| `app.as(user).explain(…)`, `explain`, the `app_explain` tool (pre-release)                                                                                                                       | `app.as(user).check(…)`: the decision's `reason` and `rule`; `appTools` gives `app_describe` and `app_run`                                                                                                                                                       |
| `specify(app, …)`, its decision tables, mutants, examples and scenarios, the testing entry's Vitest runner (pre-release)                                                                         | `createAppTest(app, { as: user })` for actions and lists, and a test per `can` (`testing.md`)                                                                                                                                                                    |
| `AppProblemCode.unpermitted`, `unknownRuleTarget`, `refusalWithoutReason`; 0.12's `resourceWithoutPermissions`, `actionWithoutPermission`, `unknownRuleResource`                                 | gone, with nothing in their place                                                                                                                                                                                                                                |
| `fromCasl(ability, { user })` (pre-release)                                                                                                                                                      | send what CASL allows as permission names in `GET /me`, or as each row's `can`                                                                                                                                                                                   |
| `backendContract(app, { table })`, `app-sdk contract --table`, OpenAPI's `x-permission` (pre-release)                                                                                            | gone: `app-sdk openapi` documents `GET /me` and a row's `can`                                                                                                                                                                                                    |

The rows marked "pre-release" never shipped in a release; they are here for code written against a build of 0.13 before it came out.

`migrate` rewrites `defineAction({ resource, … })` and `defineBulkAction({ resource, … })`, notes each action whose `run` or `undo` read a target and each `requires` and `visible`, and lists `definePermissions`, `defineCapability`, `useCapability`, an action's `capabilities`, `defineApprovals`, `ApprovalSource`, `usePermissionSession`, `nextPermissionSession`, `sessionPayload`, `hasRole`, `permitted`, `allows` and `GrantScope`, each with the line to write. A rule written as a function needs a person to read it: a permission it checked becomes `has(…)` in the `can` of what it guarded, and a condition on the record moves to the backend, which sends its answer as the row's `can`.

## Runs: one way in, safe inside

An action runs one way, for a person, an agent and a test: `app.as(user).run(action, { on, input })`. It parses the input with the action's schema (a field error sends nothing), checks with that input, applies the action's concurrency, calls it, turns a 403 into the server's decision and a 202 into a `pending` result, and writes the audit entry. `useAction`, the blocks and `appTools` add only their own state on top.

| 0.12                                                                                                                                                            | 0.13                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `action.execute(target, input, { session })`, `executeAction(…)`                                                                                                | `app.as(user).run(action, { on, input })`                                                                                                                                                                                                                                            |
| a run with no session skips the check                                                                                                                           | decided as anonymous (`app.as(null)`); `{ check: false }` for a seed or a script: the audit marks it `unchecked` (behaviour)                                                                                                                                                         |
| `execute` sends an input its schema rejects                                                                                                                     | a field error, no request (behaviour)                                                                                                                                                                                                                                                |
| a second `block` call: a `ServiceFailure` of kind `conflict`                                                                                                    | the same call joins the first; another is `denied`, `unavailable`, "it's already running" (behaviour)                                                                                                                                                                                |
| `useAction().run` rejected on failure, `submit` and `useActionDialog().submit` resolved `R \| undefined`, `useBulkAction().run` and `app.as(user).run` rejected | one `run` everywhere, never rejecting: `{ ok: true, value }` or `{ ok: false, reason, message, error }`, `reason` an `ActionFailure` (`denied` with `decision`, `pending` with the backend's `message`, `invalid`, `unexpected`) or a key of the action's `errors`; `submit` is gone |
| `Feedback`                                                                                                                                                      | `FeedbackPlace`, with `page` for the page's `<FeedbackRegion />`                                                                                                                                                                                                                     |
| an action's `success: msg(…)`, `success: Feedback.silent`                                                                                                       | `feedback: { success: msg(…) }`, `feedback: { success: false }`                                                                                                                                                                                                                      |
| a failed write shows as a toast by default                                                                                                                      | beside the control (`FeedbackPlace.inline`); `feedback: { error: FeedbackPlace.page }` or `mutations: { error }` moves it (behaviour)                                                                                                                                                |
| App SDK's own wording of a failure unless `messageSource: server`                                                                                               | your words for the code or reason, then the server's sentence wherever it gives one, then the catalog's (behaviour); `messageSource: ErrorMessage.catalog` keeps 0.12's                                                                                                              |
| an action that sends money or mail confirms only with its own `confirm`                                                                                         | `confirm: true`: a press shows a dialog and an agent asks its person; `agent: AgentPolicy.ask` asks only the agent                                                                                                                                                                   |
| `runAction(client, action, target, input, layer)` rejected on failure                                                                                           | resolves the same result; `throwIfFailed(result)` where a failure must throw, as an agent's step (migrate reads `.value` and lists a call in a `try`)                                                                                                                                |
| a `block` action ran one at a time for the whole app                                                                                                            | one at a time per person (behaviour); `action.running({ session })` asks for one                                                                                                                                                                                                     |

`migrate` rewrites `submit` on a `useAction` state to `run`, and lists every `execute` and `executeAction` with the line to write. Run `run().catch(…)` as `run()`: it never rejects. `migrate` renames `Feedback` to `FeedbackPlace`, moves an action's `success` into `feedback`, renames `useActionDialog`'s `submit` to `run`, writes a run of `useAction`, `useActionDialog`, `useBulkAction` or `app.as(user)` used as a value as `.then((result) => (result.ok ? result.value : undefined))`, and lists a `run` passed on uncalled, a `run` of `useAction`, `useActionDialog`, `useBulkAction` or `app.as(user)` inside a `try` or followed by `.catch` (a failure no longer throws: read `result.ok`) and a `feedback.success` place other than `toast` or `silent`. It reads a run as 0.12 code unless the file already reads results: one bound to a name read as `.ok` or `.reason`, one passed to `throwIfFailed`, and every run in a file that imports `ActionResult`, `ActionFailure` or `throwIfFailed` stay as they are, so run `migrate` before you write 0.13 code, or import one of those where you do. An action's own `run` gets the row first now ("Who may: one `can`").

A form's submit resolves the same result as every other `run`, with the form's words on top, and an input that fails its checks has its own reason:

| 0.12                                                                      | 0.13                                                                                            |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `useActionForm().submit` resolved `{ outcome: FormOutcome.done, result }` | `{ ok: true, value, message, partial }`                                                         |
| `{ outcome: FormOutcome.failed, error, fields, root }`                    | `{ ok: false, reason, message, error, fields, root, partial }`, with the `decision` of a denial |
| `{ outcome: FormOutcome.partial, partial }`                               | `partial` on either: the form stays open                                                        |
| `ActionFormSubmit`                                                        | `ActionFormResult<R, E>`                                                                        |
| a form whose call the backend holds for approval failed with `rootError`  | `reason: ActionFailure.pending` with the backend's sentence (behaviour)                         |

`migrate` rewrites `outcome === FormOutcome.done`, `failed` and `partial` (and `!==`) to `ok` and `partial`, renames `ActionFormSubmit`, and lists every other use of `FormOutcome`, with `result` to read as `value`.

A resource's `actions` keep each action's type, and a screen holds less by hand:

| 0.12                                                                                           | 0.13                                                                                       |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `actions: (): readonly unknown[] => [markPaid]`, `resource.actions()` unknown                  | `actions: () => [markPaid]`: `actions()` is `(typeof markPaid)[]`, row, input and result   |
| `useState` beside a `ResourceSchedule`, `ResourceCombobox`, `ResourceUpload`                   | `defaultDay`, `defaultValue`, and `name` inside a `<form>`                                 |
| `useState` beside `useDraft` and `draft.change(…)`                                             | `{...note.bind("text")}`, and `note.value`                                                 |
| `disabled={x.allowed !== true}`, `title={isRefusal(x.allowed) ? x.allowed.reason : undefined}` | `{...useAction(action).props}`: `Button` shows the reason in a tooltip and stays focusable |

`migrate` drops the annotation.

A command is a global action with a palette entry, so it runs and checks like one:

| 0.12                                                                                  | 0.13                                                                                        |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `command.execute({ session, router })`                                                | `app.as(user).run(command)`, with the command in `defineApp({ actions })`                   |
| `command.check({ session })`, `visibleFor({ … })`                                     | `app.as(user).check(command)`; `command.visibleFor({ kind: TargetKind.none }, { session })` |
| `action.check(target, { session })`                                                   | `app.as(user).check(action, { on })`; in React `useAction(action, { on }).decision`         |
| `ActionTargetKind` (`none`, `row`, `rows`, `query`) and `TargetKind` (`ids`, `query`) | `TargetKind`, with all five                                                                 |
| `command.options.keywords`                                                            | `command.palette.keywords`                                                                  |
| `CommandRunOptions`                                                                   | gone: `ActorRunOptions` on `app.as(user).run`                                               |

`migrate` rewrites `options.keywords` and lists `execute`, `check` and `CommandRunOptions`.

`confirm` is the dialog the person who presses sees, and an action with one makes an agent ask its person first. 0.12 asked only for a `confirm` with a destructive tone, so an invitation or a change of role with a `confirm` now asks too, and there is no policy that turns it off: where an agent may go on alone, take the `confirm` out. `agent` says what agents may do apart from it: `AgentPolicy.ask` makes only the agent ask, `AgentPolicy.never` keeps the action from agents (out of their tools and the screen's snapshot, and a run as an agent is refused). `action.agent` reads it; `idempotency`, `retry` and `concurrency` stay in `action.options`. `migrate` rewrites `effects: { reach: Reach.external }` to `confirm: true`, drops any other reach and lists a `Reach` or `Effects` still read.

## An action's options

| 0.12, or a pre-release of 0.13                                                                                | 0.13                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `preview: (row, input) => ({ summary, records })`, `ActionPreview`, `useActionPreview`                        | gone: say what it changes in `confirm` (`title`, `description`); the backend answers the run                                                                                                     |
| `icon: unknown` on an action, resource, nav item, command or notification kind                                | the registered icon type, `interface Register { icon: ComponentType<SVGProps<SVGSVGElement>> }`; `unknown` without one                                                                           |
| `shortcut: string` on an action, resource, nav item, command or transition, `keys` on a shortcut              | `Shortcut`: `"mod+shfit+r"` fails to compile, and `app-sdk check` reports one from JavaScript                                                                                                    |
| `feedback: { success: msg("orders.paid") }`                                                                   | `success: msg("orders.paid")`, or `(result, { row, input, navigate, run }) => text \| false`                                                                                                     |
| `feedback: { error: FeedbackPlace.page }` on an action                                                        | the app's `defineApp({ feedback: { error: { place: FeedbackPlace.page } } })`, or a `place` on the code or reason in `defineErrors`                                                              |
| `errors: { quotaExceeded: { status: 409, message } }`, `failure`                                              | `error: { 409: message }` or `error: { quotaExceeded: message }` keyed by the backend's code, or one `error` reply; the code wins over the status                                                |
| `errors` with explicit type arguments                                                                         | the error keys as the fourth: `defineAction<Order, RefundInput, Refund, 409 \| "overTotal">(orders, { … })`                                                                                      |
| `ActionErrors`, `ErrorsNeedTheirKeys`, `ActionFeedback`, `ActionMessage`                                      | `ActionErrorReplies`, `OutcomeReply`, `OutcomeText`, `AppFeedback`                                                                                                                               |
| `defineErrors({ mutations: { success, error } })`                                                             | `defineApp({ feedback: { success: { message, place }, error: { message, place } } })`, a toast with the catalog's words by default                                                               |
| `feedback:` on a reason or code in `defineErrors`                                                             | `place:`                                                                                                                                                                                         |
| `FeedbackRegion` from `@eskais/app-sdk/react`, its `children`                                                 | `FeedbackRegion` from `@/components/ui/resource-feedback` (item `resource-actions`); `useFeedback()` to draw the notices yourself                                                                |
| an action's failure inline by default                                                                         | a toast, as its success; `place: FeedbackPlace.inline` keeps it beside the control                                                                                                               |
| `onDone` on `useAction`, `runActionNow`, `ActionForm`, `ResourceActionButton`, the lists and `ResourceImport` | `onSuccess`, and `onError({ action, id, error })` beside it                                                                                                                                      |
| `effects: { reach: Reach.external }`, `Reach`, `Effects`                                                      | `confirm: true`: a press shows a dialog and an agent asks its person; `agent: AgentPolicy.ask` asks only the agent, `agent: AgentPolicy.never` keeps it from agents; another reach goes          |
| `action.effects`                                                                                              | `action.agent`, `action.confirm`, and `action.options` for `idempotency`, `retry` and `concurrency`                                                                                              |
| `defineAction(orders, { scope: [ActionScope.row, ActionScope.bulk], run: (rows, input, context) => … })`      | `defineBulkAction(orders, { batch: (rows, input, context) => … })`, `each` for one row at a time, or a `request`; it runs on one row and on a selection, and its `success` gets the `BulkResult` |
| one bulk endpoint, `defineAction(…, { scope: [ActionScope.bulk], request: { path: "bulk-close" } })`          | `defineBulkAction(…, { request: { path: "bulk-close" } })`: a path without `{id}` goes once with every id, and an answer `{ succeeded?, failed? }` says which rows failed                        |
| `scope` as a list, `ActionScope.bulk`                                                                         | `scope: ActionScope.row` or `ActionScope.global`; on a selection, `defineBulkAction`                                                                                                             |
| `action.scopes`                                                                                               | `action.scope` (`row` or `global`) and `action.bulk`                                                                                                                                             |
| a transition's `scope: [ActionScope.row, ActionScope.bulk]`                                                   | `bulk: true`                                                                                                                                                                                     |
| `Oversight.alone`, `approval`, `person`                                                                       | gone: a `needs-approval` decision waits for `Oversight.confirm`, its person's yes                                                                                                                |
| `useRunAction` from `resource-actions`                                                                        | `useNoticedAction` from `@eskais/app-sdk/react`                                                                                                                                                  |

`migrate` lists each `preview` and each name that read one.

`migrate` rewrites a `defineAction` with `scope: [ActionScope.row, ActionScope.bulk]` to `defineBulkAction` when it's mechanical: a `request`, or a `run` with a block body that returns nothing (it becomes `batch`). It writes a list of one scope as that scope and a transition's bulk scope as `bulk: true`, and notes a `run` that returns a value (`defineBulkAction` answers a `BulkResult`), type arguments, an `undo` (it gets the `BulkResult` now), `ActionScope.bulk` without `row` and a `scope` it can't read.

How a run ends is said at three levels. The action says what it means: `success` and `error`, words or a function of the result that may `navigate` or `run` another action. The app says where it shows and what to say when the action says nothing, in `defineApp({ feedback })`. A screen reacts with `onSuccess` and `onError`, and never words the notice. A reply runs once per run, never for `app.as(user).run`, and one that throws shows the app's words without failing the run.

`migrate` rewrites `feedback: { success }` to `success`, `failure` to `error`, an `errors` entry with a `message` to `error` keyed by its code or status, `onDone` to `onSuccess`, and `feedback` to `place` in `defineErrors`. It lists an action's `feedback.error`, an `errors` entry with no message or with its own `feedback`, a shorthand `{ onDone }` and `mutations`.

## Data: what a service can do, reads that aren't lists

A resource's type says what its service can do. `restService`, `springService` and `memoryService` give a `WritableService`, so `orders.service.update(…)` stays callable; a service typed `ResourceService` has optional writes now, and `readOnlyService` has none.

| 0.12                                                                         | 0.13                                                                                                                                      |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `ResourceService`'s `create`, `update` and `remove` required                 | optional: type a service with every write as `WritableService`, or call `writesOf(service).update(…)`, which refuses a write it lacks     |
| `readOnlyService({ capabilities, list, get })`, its writes stubbed to refuse | `readOnlyService` with `list`, `get` or both and no writes; without `list` it's a record, and `ResourceTable` doesn't take it             |
| a service without a write still offered it, and refused at the request       | the resource refuses the verb (`check`), as for a read-only one: no Edit, Delete or New                                                   |
| a list read for anyone, whatever the resource's permissions                  | refused, `forbidden` with the decision's sentence, when the resource's `can` denies `list` (behaviour)                                    |
| the controllers import `@tanstack/react-query`                               | they run on `@tanstack/query-core`, which `@tanstack/react-query` re-exports: list it beside React Query, at the version React Query pins |
| a metric is read by `useDashboard` only                                      | a metric is a query (`metric.key`): `useQuery(queryOptionsOf(metric, { me }))`                                                            |

`migrate` lists each call of a write the service type no longer promises, with the two ways to write it. The blocks take `ListableResource` (`ResourceTable`, `ResourceList`, `ResourcePage`) and `EditableResource` (`ResourceForm`); a resource whose service type says nothing either way is both, as before.

## Copied parts: one hook per part

The row's menu, the selection bar and a resource page's header call `useRowActions`, `useBulkActions` and `useToolbarActions` (`actions-and-errors.md`). They show what the session can't do now off with its reason, where 0.12's blocks hid a refused Edit, Delete, New and View history.

| 0.12                                                                                        | 0.13                                                                                                        |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| a copied block checking `resource.check(ResourceAction.update, row)` to hide Edit or Delete | the part's hook: the item is listed off with why                                                            |
| `runActionNow(client, action, target, layer, onDone)`, `runsAtOnce` from `resource-actions` | `runActionNow(action, { on, client, layer, notify, onDone })` and `runsAtOnce` from `@eskais/app-sdk/react` |
| `ResourceActionsMenu`'s `actions`, `target`, `before`, `after`, `onRemove`, `removeLabel`   | `items` from `useRowActions` or `useBulkActions`, with `OpenedAction` for the dialog of `opened`            |
| `ResourceSelectionBar`'s `snapshot`                                                         | gone: the hook reads the view                                                                               |
| `ResourceDetailActions`'s `labels`, `target`, `onEdit()`, `onRemove()`                      | `resource`, `row`, `onEdit(row)` and `onRemoved()`: it confirms the removal itself                          |

What an action runs on is `on` everywhere, as in `app.as(user).run`: the row, the rows, or a list's selection from `view.selection.on(rows)`; nothing for a global action. No `{ kind, row }` is written by hand any more, and one passed to `on` throws with the line to write.

| 0.12                                                                                | 0.13                                              |
| ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| `useAction(action, { kind: ActionTargetKind.row, row })`                            | `useAction(action, { on: row })`                  |
| `useActionDialog(action, target, { onSuccess })`                                    | `useActionDialog(action, { on, onSuccess })`      |
| `useActionPreview(action, target, input, { enabled })`                              | gone, with an action's `preview`: see below       |
| `useActionForm(action, target, options)`                                            | `useActionForm(action, { on, ...options })`       |
| `runAction(client, action, target, input, layer)`                                   | `runAction(client, action, { on, input }, layer)` |
| `useBulkAction(…).run(target, input)`                                               | `run(on, input)`                                  |
| `view.selection.actionTarget(rows)`                                                 | `view.selection.on(rows)`                         |
| `failedTarget(result)`                                                              | `failedRows(result)`, the rows for `on`           |
| `<ActionForm target>`, `<ActionFormDialog target>`, `<ResourceActionButton target>` | `on={row}`; nothing for a global action           |

`migrate` rewrites each of them where the target is written in place, and lists a target held in a variable with the line to write.

Your own table and form need no block and no `DataLayer`:

| 0.12                                                              | 0.13                                                                                                                           |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `useActionForm` and `useAction` need a `DataLayer` above them     | without one they run `as: app.as(user)` (the actions' `can` and the app's audit) on their own `QueryClient`                    |
| a selection of your own for `useBulkAction`                       | `useSelection(rows)`: `toggle`, `toggleAll`, `all`, `some`, and `select` for `useBulkAction`'s selection                       |
| `useDataLayer().app` without an `app` prop: an open `defineApp()` | `undefined`: the layer acts as an open app without loading what checks and runs actions; pass `app`, or `defineApp()` your own |

`migrate` lists each read of `useDataLayer().app`.

`migrate` rewrites the import of a part that changed files (`ResourceOwnScreen` and `ResourceRecordMissing` are in `resource-own-screen` now). A copy of a block you edited isn't converted: add the item again and make your edits on it.

`migrate` lists every copied block file it had to rewrite or would leave a note in, by the item to add again (`npx shadcn@4.23.0 add @eskais/resource-table --overwrite`), once at its first line and without the API notes inside it, since the new file replaces them; it also lists a 0.12 copy of `resource-actions.tsx`, `resource-actions-menu.tsx`, `resource-row-actions.tsx`, `resource-selection-bar.tsx`, `resource-detail-parts.tsx` and `resource-page.tsx`, whose part 0.13 moved into a hook. A copy you didn't edit is re-added as it is; for one you edited, add it again and move your edit onto the new file, which is mostly layout now.

## Screens: only what the app declares

A `ResourcePage` or `ResourceTable` shows its search, declared filters, rows and pages. The rest shows once asked for:

| 0.12                                                                                       | 0.13                                                                                                         |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| a list's Export button, columns menu and saved views, on by default                        | `exporter`, `columnMenu`, `savedViews`; views show on their own when the view declares `presets`             |
| `toolbar={true}`, `toolbar={false}`                                                        | gone: nothing to turn off; `toolbar` takes a bar of your own                                                 |
| the resource's `actions` in every row menu and selection bar                               | `rowActions={[refund]}`, `bulkActions={[archive]}`; the record's page and the header keep the resource's own |
| `<ResourceTable actions={[refund]}>`, `actions={false}`                                    | `rowActions={[refund]}`, `rowActions={false}`                                                                |
| Edit, Delete and "View history" in the menu of rows that open a page                       | on the record's page; in the menu too with `rowActions={[ResourceAction.update]}`                            |
| Delete for the selected rows, on by default                                                | `bulkActions={[ResourceAction.remove]}`                                                                      |
| `<ResourceList views>`                                                                     | `savedViews`                                                                                                 |
| `detail: { primary: "orders.refund" }`, `<ResourceDetail primary>`                         | put that action first in `actions`                                                                           |
| the `ResourceScreen` constants (`ResourceScreen.create`)                                   | `ScreenKind` (`ScreenKind.create`); `ResourceScreen` is a component                                          |
| the `resource-screen` item, `ResourceOwnScreen` from `@/components/ui/resource-screen`     | the `resource-own-screen` item, `@/components/ui/resource-own-screen`                                        |
| `ResourceTableToolbar` from `resource-table-toolbar`                                       | `ResourceTableTools`, `ResourceColumnMenu` and `ResourceExportMenu`, a file each                             |
| `<ResourceBoard>` with its search, filters and saved views, `toolbar={false}` to hide them | `filterUi={ServerDataTableFilterUi.chips}`, `savedViews`; `toolbar` takes controls of your own               |
| `<ResourceCalendar>` with the switch between four views                                    | `views={[CalendarView.week, CalendarView.month]}`; the week alone by default                                 |
| `<NotificationsPage>` with its unread and kind filters and a checkbox per row              | `filters={[NotificationsFilter.unread, NotificationsFilter.kind]}`, `selection`                              |
| a create in `ResourcePage` goes back to the list                                           | it opens the new record when it has a page; `afterCreate={AfterCreate.list}` goes back                       |
| "Open" in the menu of rows a press already opens                                           | gone; `ResourceRowActions onOpen` shows it for rows a press doesn't open                                     |

`Hidden` from a resource's `can` now leaves out that verb's button, and its form's path is the forbidden page.

## Imports: one entry per feature

`@eskais/app-sdk` and `@eskais/app-sdk/react` keep what most screens use. Each optional feature has its own entry, with its hooks in a `/react` beside it, so an app imports what it uses and its editor offers only that:

| Entry                        | Holds                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `@eskais/app-sdk/files`      | upload, files, import and export                                                                              |
| `@eskais/app-sdk/live`       | live data, jobs, notifications, refresh, the clock and leases                                                 |
| `@eskais/app-sdk/history`    | record history and the audit trail                                                                            |
| `@eskais/app-sdk/features`   | dashboards, boards, flows, workflows, consent, threads, assignees, drafts, recurrence and the command palette |
| `@eskais/app-sdk/appearance` | the app's look: `defineAppearance` and its choices, without the catalog in the first bytes                    |
| `@eskais/app-sdk/settings`   | settings, preferences and tenants                                                                             |
| `@eskais/app-sdk/auth`       | the backend session, Better Auth, the query codec, the idle timeout and the shared session end                |
| `@eskais/app-sdk/i18n`       | the adapters for next-intl, i18next and FormatJS                                                              |
| `@eskais/app-sdk/spring`     | the Spring Data service, its filter, params and error format                                                  |

`@eskais/app-sdk/blocks` and `@eskais/app-sdk/blocks/react` hold the plumbing Eskais UI's registry blocks share, with no stability guarantee across minors: an app never imports from them. About 160 internals the two entries exported before aren't exported at all, among them the controller factories (`createResourceList`, `createBoard`…: use the hooks, `defineController` or `createAppTest`), the cache internals and query keys, and the per-feature label dictionaries (`dataLabelsEn` and `dataLabelsEs` are in `@eskais/app-sdk/testing`).

`migrate` moves each import to its entry and lists every name no entry exports. The values that moved, with their types:

| 0.12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 0.13                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `chunkedTransport`, `ChunkProtocol`, `contentDisposition`, `customTransport`, `defineExport`, `defineImport`, `defineUpload`, `exportCsv`, `ExportFormat`, `ExportOutcomeKind`, `exportParams`, `exportXlsx`, `FileFormat`, `FileReadError`, `ImportMode`, `ImportRowAction`, `InlineEncoding`, `inlineTransport`, `localResumeStore`, `multipartTransport`, `rawTransport`, `readXlsx`, `saveFile`, `signedPostTransport`, `signedUrlTransport`, `toCsv`, `toXlsx`, `tusTransport`, `UploadAuth`, `UploadIssueCode`, `UploadLabel`, `UploadMethod`, `uploadRequest`, `UploadTransportKind`, `xlsxMediaType`, from `@eskais/app-sdk` | `@eskais/app-sdk/files`          |
| `useUpload`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `@eskais/app-sdk/files/react`    |
| `createLease`, `defineJob`, `defineLive`, `defineNotificationPreferences`, `defineNotifications`, `eventSourceHub`, `eventSourceJob`, `eventSourceLive`, `Granularity`, `JobState`, `LeaseStatus`, `LiveEventType`, `LiveStatus`, `memoryNotifications`, `NotificationAct`, `PollStatus`, `pollUntil`, `restNotifications`, `springNotifications`, `subscribeNow`, `WorkErrorCode`, from `@eskais/app-sdk`                                                                                                                                                                                                                           | `@eskais/app-sdk/live`           |
| `useCooldown`, `useJob`, `useJobs`, `useLease`, `useLive`, `useNotifications`, `useNow`, `usePollUntil`, `useResourceFeed`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `@eskais/app-sdk/live/react`     |
| `audited`, `AuditOutcome`, `auditRedacted`, `defineAudit`, `diffSnapshots`, `historyWords`, `memoryAuditSink`, `restAuditSink`, `restHistory`, `RevisionKind`, from `@eskais/app-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                | `@eskais/app-sdk/history`        |
| `useAuditLog`, `useResourceHistory`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `@eskais/app-sdk/history/react`  |
| `Aggregate`, `AssigneeToken`, `Compare`, `ConsentIssue`, `defineAssignee`, `defineBoard`, `defineCommand`, `defineConsent`, `defineDashboard`, `defineDraft`, `defineFlow`, `defineMetric`, `defineSearch`, `defineThread`, `defineWorkflow`, `DraftPersist`, `DraftRestore`, `DraftStatus`, `FlushOn`, `LimitLevel`, `MetricFormat`, `RecurrenceFrequency`, `restThread`, `SeriesScope`, `ThreadAuthorRole`, `ThreadMessageKind`, `TileKind`, `TimeBucket`, `withConsents`, from `@eskais/app-sdk`                                                                                                                                  | `@eskais/app-sdk/features`       |
| `useBoard`, `useDashboard`, `useDraft`, `useDraftState`, `useFlow`, `useSearch`, `useThread`, `useWorkflow`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `@eskais/app-sdk/features/react` |
| `AppearanceColorScheme`, `AppearanceDensity`, `AppearancePalette`, `AppearanceTheme`, `defineAppearance`, from `@eskais/app-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `@eskais/app-sdk/appearance`     |
| `betterAuthTenants`, `claimTenants`, `cookiePreferences`, `defineSettings`, `defineTenant`, `localPreferences`, `memoryPreferences`, `OverrideError`, `OverrideIssueCode`, `remotePreferences`, `servicePreferences`, `sessionPreferences`, `settingsItem`, `SettingsScope`, `tenantKey`, `TenantLanding`, `TenantLocation`, `tenantMessages`, `TenantTransport`, from `@eskais/app-sdk`                                                                                                                                                                                                                                             | `@eskais/app-sdk/settings`       |
| `AppearanceScript`, `SettingsHydration`, `useAppearance`, `useSettings`, `useTenant`, `useTenantInvitations`, `useTenantLocale`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `@eskais/app-sdk/settings/react` |
| `announceSessionEnd`, `backendRewrites`, `backendSession`, `betterAuthPermissions`, `betterAuthServerSession`, `betterAuthSession`, `betterAuthUser`, `createBackendClient`, `createIdleTimeout`, `createSessionHolds`, `defineQueryCodec`, `firebaseErrors`, `flagParam`, `IdleStatus`, `listParam`, `PageStyle`, `QueryPreset`, `safeNextPath`, `shareSessionEnd`, `SignInCode`, `SortSyntax`, `tokenParam`, from `@eskais/app-sdk`                                                                                                                                                                                                | `@eskais/app-sdk/auth`           |
| `useBetterAuthUser`, `useIdleHold`, `useIdleTimeout`, `useReauthenticate`, `useSharedSessionEnd`, from `@eskais/app-sdk/react`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `@eskais/app-sdk/auth/react`     |
| `fromI18next`, `fromIntl`, `fromNextIntl`, from `@eskais/app-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `@eskais/app-sdk/i18n`           |
| `springErrors`, `springFilter`, `springParams`, `springService`, from `@eskais/app-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `@eskais/app-sdk/spring`         |
| `dataLabelsEn`, `dataLabelsEs`, from `@eskais/app-sdk`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `@eskais/app-sdk/testing`        |

## Labels: each feature's own

A feature's labels ship with it, so a screen carries only the words it shows. Each has its own `…LabelsOf` in `@eskais/app-sdk`, with a `…Labels` type: `dataLabelsOf` for records, lists, forms and exports (`DataLabels`), `actionLabelsOf` for what running an action says (`ActionLabels`), and `flowLabelsOf`, `consentLabelsOf`, `paletteLabelsOf`, `uploadLabelsOf`, `linesLabelsOf`, `boardLabelsOf`, `dashboardLabelsOf`, `scheduleLabelsOf`, `historyLabelsOf`, `threadLabelsOf`, `seriesLabelsOf`, `workflowLabelsOf`, `assigneeLabelsOf`, `governanceLabelsOf`, `workLabelsOf`, `editConflictLabelsOf`, `sessionLabelsOf`, `languageLabelsOf`, `tenantLabelsOf`, `viewSharingLabelsOf`, `handlerLabelsOf`, `settingsScreenLabelsOf`, `notificationsScreenLabelsOf` and `appearanceScreenLabelsOf` for the section of the same name in the catalog. `useLabels(part, resource?)` reads one in the `DataLayer`'s language; outside React, call the part with a locale: `historyLabelsOf(locale)`. The catalog's keys don't change, so an app's catalog and `resources.<key>` texts word them as before.

| 0.12                                             | 0.13                                                                                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `useLabels()`, `useLabels(resource)`             | `useLabels(dataLabelsOf)`, `useLabels(dataLabelsOf, resource)`                       |
| `useDataLayer().labels`                          | `useLabels(dataLabelsOf)`                                                            |
| `labels.history`, `labels.board`, `labels.work`… | `useLabels(historyLabelsOf)`, `useLabels(boardLabelsOf)`, `useLabels(workLabelsOf)`… |
| `labels.importTitle`, `labels.saveView`…         | `useLabels(importLabelsOf)` for imports, `useLabels(viewLabelsOf)` for saved views   |
| `DataLabels["work"]`, `DataLabels["session"]`…   | `WorkLabels`, `SessionLabels`…, or `FeatureLabels["work"]`                           |
| `dataLabelsEn.work`, `dataLabelsEs.session`…     | `featureLabelsEn.work`, `featureLabelsEs.session`… (`@eskais/app-sdk/testing`)       |

`migrate` rewrites the first two rows and lists each place that reads a feature's section from them.

Two names on the screen changed, which tests and guides that find a control by name notice:

| 0.12                                | 0.13                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ResourceForm`'s button: "Save"     | "Create product" (`labels.createRecord(one)`) and "Save changes" (`labels.saveChanges`); the resource's `submit` says others |
| a relation's link: "Customer: Acme" | "Acme", the text it shows                                                                                                    |

## Testing

`@eskais/app-sdk/testing` keeps one browser runner, `createE2E` with `playwrightTabOpener`, and `visualMatrix`. An agent's steps run through the bridge's `agent.act`, and `decisionOf(result.error)` reads the outcome (`testing.md`).

| 0.12                                                                                                                                     | 0.13                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expectAgentAllowed(agent, steps)`                                                                                                       | `agent.act({ steps })`, then `expect(result.ok).toBe(true)`                                                                                          |
| `expectAgentRefused(agent, steps, { code, reason, action })`                                                                             | `expect(decisionOf(result.error)).toMatchObject({ kind: DecisionKind.denied, code, reason: expect.stringContaining(…) })`; the step names the action |
| `expectAgentNeedsApproval(agent, steps)`                                                                                                 | `expect(decisionOf(result.error)).toMatchObject({ kind: DecisionKind.needsApproval })`                                                               |
| `AgentRefusalKind`, `AgentRefusal`, `agentRefusalOf`                                                                                     | `RefusalKind` and `DecisionKind`, `Decision`, `decisionOf`                                                                                           |
| `expectAgentCanSee`, `findAgentEntry`, `readAgentSnapshot`, `runAgentSteps`, `agentApprovalGate`, `AgentExpectationError`, `AgentDriver` | removed: read `agent.snapshot()` and run `agent.act` (listed by `migrate`)                                                                           |
| `pageAgent`, `provideModelContext`                                                                                                       | internal: `createE2E` (listed by `migrate`)                                                                                                          |

`createE2E`, `playwrightTabOpener`, `visualMatrix`, `createAppTest` and `decisionOf` are new in 0.13: 0.12.0 had none of them.

`expectAgentNeedsApproval` with a `gate` tested the frontend's approvals, which are gone: have the test backend answer 202 and expect `ActionFailure.pending`. Without a gate it checks an agent's step that waits for its person's yes, still `needs-approval`. `migrate` lists it.
