import { z } from "zod"

import {
  data,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  memoryService,
  textField,
} from "../../../../src/index.ts"

export const notes = defineResource("notes", {
  one: "Note",
  other: "Notes",
  service: memoryService(z.object({ id: z.number(), title: z.string() }), { rows: [] }),
  title: (row) => row.title,
  fields: {
    id: data(z.number()),
    title: textField({ label: "Heading", description: "What the list shows.", placeholder: "Groceries" }),
  },
})

export const archive = defineAction(notes, { id: "notes.archive", label: "Archive", run: () => Promise.resolve() })

export const app = defineApp({
  resources: [notes],
  actions: [archive],
  locales: [defineLocale("en"), defineLocale("es", { words: { notes: () => import("./notes.es.ts") } })],
})
