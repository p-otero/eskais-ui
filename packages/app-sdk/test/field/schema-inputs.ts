import { z } from "zod"
import { z as mini } from "zod/mini"

import {
  ActionScope,
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  defineValues,
  restService,
} from "../../src/index.ts"
import { defineBoard, defineWorkflow } from "../../src/entry/features.ts"
import { defineSettings } from "../../src/entry/settings.ts"
import { choice, group, lines } from "./shown-fields.ts"

const reason = z.object({ reason: z.string() })
const reasonMini = mini.object({ reason: mini.string() })
const run = () => Promise.resolve()

const tasks = defineResource("tasks", {
  one: "Task",
  other: "Tasks",
  title: () => "",
  service: restService("/tasks"),
  fields: { id: data(z.number()), stage: choice(defineValues({ open: "Open", done: "Done" }), { required: true }) },
})

// Spec: a schema where field functions go is refused at run time, so the compiler says it first: "Index signature for
// type 'string' is missing in type 'ZodObject<…>'".

// @ts-expect-error -- an action's input.
export const action = defineAction({ id: "a", label: "A", scope: ActionScope.global, input: reason, run })
// @ts-expect-error -- the same with `zod/mini`.
export const actionMini = defineAction({ id: "a", label: "A", scope: ActionScope.global, input: reasonMini, run })
// @ts-expect-error -- a row action's.
export const rowAction = defineAction(tasks, { id: "tasks.a", label: "A", input: reason, run })
// @ts-expect-error -- a bulk one's.
export const bulk = defineBulkAction(tasks, { id: "tasks.b", label: "B", input: reason, each: run })

export const workflow = defineWorkflow({
  resource: tasks,
  field: "stage",
  // @ts-expect-error -- a transition's.
  transitions: { finish: { from: ["open"], to: "done", input: reason } },
})

export const board = defineBoard(tasks, {
  groupBy: "stage",
  // @ts-expect-error -- a board's column's.
  move: { into: { done: { input: reason } } },
})

export const boardWithAllowed = defineBoard(tasks, {
  groupBy: "stage",
  wipLimits: { open: 3 },
  // @ts-expect-error -- a column that `allowed` doesn't name.
  move: { allowed: { done: [] }, into: { open: { input: reason } } },
})

// @ts-expect-error -- a list of lines.
export const inLines = lines(reason)
// @ts-expect-error -- a group.
export const inGroup = group(reason)

export const inResource = defineResource("r", {
  one: "",
  other: "",
  title: () => "",
  service: restService("/r"),
  // @ts-expect-error -- a resource's fields.
  fields: reason,
})

export const inFilters = defineResource("f", {
  one: "",
  other: "",
  title: () => "",
  service: restService("/f"),
  fields: { id: data(z.number()) },
  // @ts-expect-error -- its filters.
  filterFields: reason,
})

// @ts-expect-error -- an app's settings.
export const settings = defineSettings({ id: "s", fields: reason })
