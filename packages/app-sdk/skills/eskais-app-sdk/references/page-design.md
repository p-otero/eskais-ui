# Page design

How a page built with the blocks should look, and what to check before calling it done. The blocks draw most of it by default: the work is choosing what to show, and not adding a second version of what's already there.

## Contents

- What the blocks already do
- A resource with all of it
- A list
- A record's page
- A form
- A dashboard
- Narrow screens
- Look at it before you finish

## What the blocks already do

Don't rebuild these, and don't put a copy beside them:

- **One toolbar over a table.** Search and the filters you declared share one row, with the columns menu, views and export if you asked for them. With rows selected, the count and the bulk actions take its place, so the rows don't move. "Save view" shows once there is something to save, and the view picker once there is a view to pick.
- **A row opens its record**, pressed anywhere but on a control. The title column is the link, so a "View" button or column is redundant.
- **One main button on a record's page.** The rest go in a "More actions" menu, the destructive ones last.
- **The status stands beside the title**, and the record's facts leave out what the heading says.
- **The list, the record and the form start at the same edge.** A page of your own between them uses `PageLayout variant="workspace"` and `PageHeader`, never a centred column of its own.

## A resource with all of it

```tsx
// admin/design-invoices.ts
import {
  data,
  defineBulkAction,
  defineResource,
  defineValues,
  MobileSlot,
  restService,
  TextFormat,
  type AnyAction,
} from "@eskais/app-sdk"
import { z } from "zod/mini"

import { choice, date, money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

const invoiceStatus = defineValues({
  draft: "Draft",
  sent: { label: "Sent", tone: Tone.info },
  paid: { label: "Paid", tone: Tone.success },
})

const capability = z.object({ allowed: z.boolean(), reason: z.optional(z.string()) })

export const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: restService("/api/invoices"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true }),
    customer: text({ label: "Customer", required: true, column: { mobile: MobileSlot.description } }),
    status: choice(invoiceStatus, { label: "Status", readOnly: true, filter: true }),
    dueAt: date({ label: "Due", required: true, filter: true }),
    total: money({ label: "Total", required: true, column: { mobile: MobileSlot.meta } }),
    notes: text({ label: "Notes", format: TextFormat.multiline, column: false }),
    can: data(z.optional(z.object({ markPaid: capability }))),
  },
  actions: (): readonly AnyAction[] => [markInvoicePaid],
})

export const markInvoicePaid = defineBulkAction(invoices, {
  id: "invoices.markPaid",
  label: "Mark as paid",
  // Spec: the backend says whether it can be paid now, and why not: the button shows its reason.
  can: ({ row }) => row?.can?.markPaid,
  request: { path: "{id}/pay" },
})
```

`<ResourcePage resource={invoices} rowActions={[markInvoicePaid]} bulkActions={[markInvoicePaid]} />` is then the list, the record's page and the form.

## A list

1. **Four to six columns.** The title first, then what people compare or scan by. The rest belongs on the record's page: `column: false` on the field, or `Column.optional` with `columnMenu` for one people turn on.
2. An amount is a `money` field, a status a `choice` over values with tones, and a date people scan a `date` or `datetime({ relative: true })`. Never format by hand in a cell.
3. Three filters or fewer each get a button, more share an "Add filter" menu. Say `filter` on the ones people use every day, not on every field.
4. Scopes (tabs with counts) are for the few states people work through, like "To ship". A filter that repeats a scope is noise.
5. No description under the title that says what the title says ("Manage your orders"). Leave `description` out unless it tells something new.

## A record's page

1. **Put the next step first** in the resource's `actions`: the first one is the main button, the action people come to the page for. While it can't run on a record, Edit takes its place.
2. **Say it once.** A value in the heading, the facts card or the aside shows in one of them only.
3. With related lists the facts go beside the tabs by themselves. Without them, up to eight fields read in one card; past that, group them with `detail: { sections }`.
4. `detail: { aside }` is for one thing the person acts on (a follow-up, a balance), not for more fields.
5. A related list shows three or four columns, and never the column of the record it's on.

## A form

1. Order `fields` as the person thinks of them, what identifies the record first, not in the backend's order.
2. Short fields pair up in two columns and long ones take the row; the blocks do that. Use `form: { colSpan: 2 }` for one that needs the width.
3. Leave out what the server fills in (dates, numbers, totals).

## A dashboard

1. **Three or four figures, each with its change** (`StatDelta value comparison`). A figure with nothing to compare it with rarely earns a tile.
2. One main chart, as wide as the page. Then the few records that need attention today, with a link to the whole list.
3. The period and the other filters sit in the `PageHeader`'s `actions`, beside the title, and change everything below.
4. `<StatGroup narrow={StatGroupNarrow.rows}>` turns the tiles into one compact card of rows on a phone.

## Narrow screens

At 760px and below `ResourcePage` shows a card list. Each card takes the fields with a `column: { mobile }` slot (the title, one or two `MobileSlot.description`s, the amount in `MobileSlot.meta`) and the status column by itself. Four values are plenty. Search stays on screen and the filters open in a sheet.

## Look at it before you finish

Types and tests don't see a crowded page. Open every screen you built, or capture it, at 1280px and at 390px, in light and in dark, with realistic data (long names, an empty list, one row and many), and answer:

1. What is the first thing you see? It should be the record's name or the figure, not a toolbar.
2. Is there one highlighted button? Two compete and none guides.
3. Does anything appear twice: a value, a button, a title and its breadcrumb?
4. Do the columns line up, with the amounts to the end and nothing cut short?
5. At 390px, does anything scroll sideways, wrap into a third line or hide what people came for?
6. Can something go? Remove it and look again. Fewer rows of controls beats smaller ones.

Fix it by declaring less or choosing another option of the block. If that needs an override of a block's spacing, borders or shadows, the page is usually asking for another layout.
