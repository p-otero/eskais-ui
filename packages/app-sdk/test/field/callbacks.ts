import { z } from "zod/mini"

import {
  ActionScope,
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  defineValues,
  Loaded,
  PagePositionKind,
  readOnlyService,
  restService,
  type CallContext,
  type Query,
  type Row,
  Hidden,
} from "../../src/index.ts"
import { defineSettings } from "../../src/entry/settings.ts"
import { defineBoard, defineWorkflow } from "../../src/entry/features.ts"
import { useWorkflow } from "../../src/react/entry/features.ts"
import { choice, group, lines, money, number, relation, text } from "./shown-fields.ts"

type IsAny<T> = 0 extends 1 & T ? true : false

// Spec: asks for one more argument where the value is `any`, which every wrong name passes through.
declare function known<T>(value: T, ...missing: IsAny<T> extends true ? ["the value is `any`"] : []): void

declare const untyped: ReturnType<typeof JSON.parse>
// @ts-expect-error -- the check itself: Expected 2 arguments, but got 1.
known(untyped)

const visitStatus = defineValues({ open: "Open", done: "Done" })

const page = { capabilities: { position: PagePositionKind.page } }

export const inline = defineResource("inline", {
  one: "Part",
  other: "Parts",
  title: (row) => {
    known(row)
    return row.name
  },
  heading: (row) => {
    known(row)
    return row.name
  },
  service: {
    ...page,
    list: (query, context) => {
      known(query)
      known(query.filter)
      known(query.filter.stock)
      known(context)
      return Promise.resolve({ items: [], total: 0 })
    },
    get: (id, context) => {
      known(id)
      known(context)
      return Promise.resolve({ id, name: "", stock: 1, price: 1, lines: [] })
    },
    create: (input, context) => {
      known(input)
      known(input.name)
      known(context)
      return Promise.resolve({ id: 1, name: input.name, stock: 1, price: 1, lines: [] })
    },
    update: (id, patch, { version }) => {
      known(id)
      known(patch)
      known(patch.stock)
      known(version)
      return Promise.reject(new Error("offline"))
    },
    remove: (target) => {
      known(target)
      return Promise.resolve()
    },
  },
  fields: {
    id: data(z.number()),
    name: text({
      required: true,
      validate: (value) => {
        known(value)
        return undefined
      },
      display: (value) => {
        known(value)
        return value
      },
    }),
    stock: number({
      filter: true,
      can: (context) => {
        known(context)
        return context.has("stock") || Hidden
      },
    }),
    price: money(),
    value: money({ computed: true }),
    lines: lines(
      { id: data(z.number()), units: number({ required: true }), double: number({ computed: true }) },
      {
        loaded: Loaded.detail,
        computed: {
          double: (line) => {
            known(line)
            // @ts-expect-error -- what's worked out isn't in the line.
            void line.double
            return line.units * 2
          },
        },
      },
    ),
  },
  computed: {
    value: (row) => {
      known(row)
      return row.price * row.stock
    },
  },
  can: {
    update: (context) => {
      known(context.row)
      return context.has("write")
    },
  },
  check: (values, { row }) => {
    known(values)
    known(row)
    return undefined
  },
  hidden: {
    stock: (values, { row }) => {
      known(values)
      known(row)
      return values.name === ""
    },
  },
  locked: {
    price: (values, { row }) => {
      known(values)
      return row?.stock === 0
    },
  },
  messages: {
    saved: (row) => {
      known(row)
      return row.name
    },
  },
})

export const restock = defineAction(inline, {
  id: "inline.restock",
  input: { units: number({ required: true }), why: text() },
  can: ({ row }) => {
    known(row)
    return row?.stock === 0
  },
  check: (input, { row }) => {
    known(input)
    known(row)
    return undefined
  },
  hidden: { why: (values) => values.units === 1 },
  defaults: (row) => {
    known(row)
    return { units: row.stock }
  },
  optimistic: (row, input) => {
    known(row)
    known(input)
    return { ...row, stock: input.units }
  },
  run: (row, input, context) => {
    known(row)
    known(input)
    known(context)
    return Promise.resolve({ units: input.units })
  },
  undo: (row, result, context) => {
    known(row)
    known(result)
    known(context)
    return Promise.resolve()
  },
  success: (result, { row, input }) => {
    known(result)
    known(row)
    known(input)
    return row.name
  },
})

export const restockAll = defineBulkAction(inline, {
  id: "inline.restockAll",
  batch: (rows, input, context) => {
    known(rows)
    known(input)
    known(context)
    return Promise.resolve()
  },
})

export const settings = defineSettings({
  id: "store",
  fields: { rows: number({ min: 10 }), size: choice([{ value: 1, label: "Small" }]) },
  defaults: { rows: 25, size: 1 },
  check: (values) => {
    known(values)
    known(values.rows)
    return undefined
  },
})

export const apart = defineResource("apart", {
  one: "",
  other: "",
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text() },
  service: restService("/api/apart"),
})

// Spec: TypeScript reads a call's argument before the fields beside it, so a service in a call says its id's type.
export const reads = defineResource("reads", {
  one: "",
  other: "",
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text() },
  service: readOnlyService({
    list: (query, context) => {
      known(query)
      known(context)
      return Promise.resolve({ items: [], total: 0 })
    },
    get: (id: number) => Promise.resolve({ id, name: "" }),
  }),
})

export const wrongInline = defineResource("wrong-inline", {
  one: "",
  other: "",
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text() },
  // @ts-expect-error -- a service whose records aren't the fields': Type 'string' is not assignable to type 'number'.
  service: { ...page, list: () => Promise.resolve({ items: [], total: 0 }), get: () => Promise.resolve({ id: "x" }) },
})

declare const texts: {
  capabilities: { position: typeof PagePositionKind.page }
  list(query: Query<unknown>, context: CallContext): Promise<{ items: { id: number; stock: string }[]; total: number }>
  get(id: number, context: CallContext): Promise<{ id: number; stock: string }>
}
export const wrongApart = defineResource("wrong-apart", {
  one: "",
  other: "",
  title: (row) => String(row.stock),
  fields: { id: data(z.number()), stock: number() },
  // @ts-expect-error -- a service of other records: The service's "stock" holds another type than its field.
  service: texts,
})

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
declare function same<A, B>(yes: Same<A, B>): void
same<Row<typeof inline>["stock"], number>(true)
same<ReturnType<typeof settings.getSnapshot>["values"]["size"], number>(true)

export const visits = defineResource("visits", {
  one: "Visit",
  other: "Visits",
  service: restService("/api/visits"),
  title: (row) => {
    known(row.part)
    return row.part?.name ?? String(row.part_id)
  },
  fields: {
    id: data(z.number()),
    part_id: relation(() => inline, { show: "name", load: true }),
    spare_ids: relation(() => inline, { show: "name", load: true, multiple: true }),
    model: relation(() => inline, { show: "name", load: true }),
    status: choice(visitStatus),
  },
})
same<Row<typeof visits>["part"], Row<typeof inline> | undefined>(true)
same<Row<typeof visits>["part_id"], number>(true)
same<Row<typeof visits>["spare"], Row<typeof inline>[] | undefined>(true)
same<Row<typeof visits>["model_record"], Row<typeof inline> | undefined>(true)

// Spec: a field a rule may hide is optional where it's sent, as in an action's: the others stay as they were declared.
export const cancelling = defineWorkflow({
  resource: visits,
  field: "status",
  transitions: {
    finish: {
      from: ["open"],
      to: "done",
      input: {
        kind: text({ required: true }),
        reason: text({ required: true }),
        detail: group({ code: text({ required: true }), more: text({ required: true }) }, { required: true }),
      },
      hidden: { reason: ({ kind }, { row }) => kind !== "other" || row.status === "done" },
      check: ({ reason }) => (reason === "" ? { reason: "Say why." } : undefined),
      run: (row, input, context) => {
        known(row)
        known(context)
        same<typeof input.kind, string>(true)
        same<typeof input.reason, string | undefined>(true)
        // @ts-expect-error -- the rule may have hidden it: 'input.reason' is possibly 'undefined'.
        void input.reason.length
        return Promise.resolve(input.kind.length)
      },
    },
    reopen: {
      from: ["done"],
      to: "open",
      input: { reason: text({ required: true }) },
      run: (_row, input) => {
        same<typeof input.reason, string>(true)
        return Promise.resolve(input.reason.length)
      },
    },
    move: {
      from: ["open"],
      to: "done",
      input: { reason: text({ required: true }), note: text({ required: true }) },
      hidden: { reason: ({ note }) => note === "" },
      request: {
        path: "{id}/move",
        body: (input) => {
          same<typeof input.reason, string | undefined>(true)
          same<typeof input.note, string>(true)
          return { reason: input.reason ?? null }
        },
      },
    },
    nothing: { from: ["open"], to: "done" },
  },
})
type SentBy<A extends { readonly "~types"?: { readonly input: unknown } }> = NonNullable<A["~types"]>["input"]
type Finish = SentBy<(typeof cancelling.actions)["finish"]>
same<Finish["reason"], string | undefined>(true)
same<Finish["kind"], string>(true)
same<SentBy<(typeof cancelling.actions)["reopen"]>["reason"], string>(true)
same<SentBy<(typeof cancelling.actions)["move"]>["reason"], string | undefined>(true)

export const mistaken = defineWorkflow({
  resource: visits,
  field: "status",
  transitions: {
    finish: {
      from: ["open"],
      to: "done",
      input: { reason: text({ required: true }) },
      // @ts-expect-error -- a rule for a field it doesn't ask: is not assignable to "hidden names no field of this form".
      hidden: { raeson: () => true },
    },
  },
})

export const mistakenAction = defineAction({
  id: "mistaken",
  label: "Mistaken",
  scope: ActionScope.global,
  input: { reason: text({ required: true }) },
  // @ts-expect-error -- the same in an action.
  hidden: { raeson: () => true },
  run: (input) => Promise.resolve(input),
})

export const mistakenResource = defineResource("mistaken", {
  one: "Mistaken",
  other: "Mistaken",
  service: restService("/mistaken"),
  title: () => "",
  fields: { id: data(z.number()), reason: text({ required: true }) },
  // @ts-expect-error -- and in a resource.
  hidden: { raeson: () => true },
})

// Spec: `useWorkflow` runs a transition with its fields' values, not with the fields.
export function useCancelling(visit: Row<typeof visits>) {
  const { run } = useWorkflow(cancelling, visit)
  void run("finish", { kind: "late", detail: { code: "a", more: "b" } })
  void run("reopen", { reason: "again" })
  // @ts-expect-error -- it asks for the reason: Property 'reason' is missing.
  void run("reopen", {})
  void run("nothing")
}
export const cancellingBoard = defineBoard(visits, { groupBy: "status", move: cancelling })

export const visiting = defineWorkflow({
  resource: visits,
  field: "status",
  final: ["done"],
  transitions: {
    finish: {
      from: ["open"],
      to: "done",
      input: { note: text({ required: true }) },
      can: ({ row }) => {
        known(row)
        return row.status === "open"
      },
      run: (row, input, context) => {
        known(row)
        known(input)
        known(context)
        return Promise.resolve(input.note)
      },
    },
    // @ts-expect-error -- a state the field doesn't have: Type '"closed"' is not assignable to type '"done" | "open"'.
    close: { from: ["open"], to: "closed" },
  },
})
