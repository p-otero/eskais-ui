import { describe, expect, test } from "vitest"
import { z } from "zod"

import de from "../../locales/de.json"
import en from "../../locales/en.json"
import es from "../../locales/es.json"
import fr from "../../locales/fr.json"
import pt from "../../locales/pt.json"
import {
  data,
  defineAction,
  defineLocale,
  defineResource,
  memoryService,
  textField,
  TextFormat,
} from "../../src/index.ts"
import { historyEntries } from "../../src/history/history.ts"
import { historyWords, restHistory, RevisionKind, type Revision } from "../../src/entry/history.ts"

const catalogs = { de, en, es, fr, pt }

const order = z.object({ id: z.number(), number: z.string(), status: z.string(), secret: z.string() })
type Order = z.infer<typeof order>

const base: Order = { id: 7, number: "P-7", status: "draft", secret: "a" }
const person = { id: "u1", name: "Ana Ruiz" }

const approve = defineAction<Order>({
  id: "historyOrders.approve",
  label: "Aprobar",
  run: () => Promise.resolve(undefined),
})
const reviewed = defineResource("historyOrders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order, { rows: [] }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: textField(),
    status: textField(),
    secret: textField({ format: TextFormat.password }),
  },
  actions: () => [approve],
})

describe("actions in the history", () => {
  test("an action among snapshots says what was done and leaves the snapshots' own changes alone", () => {
    const revisions: Revision<Order>[] = [
      { id: 4, at: 4, snapshot: { ...base, status: "paid" } },
      { id: 3, at: 3, actor: person, action: "approve", step: "finance", reason: "  " },
      { id: 2, at: 2, snapshot: { ...base, number: "P-8" } },
      { id: 1, at: 1, action: "submit" },
    ]
    const entries = historyEntries(reviewed, revisions, { complete: true })
    expect(entries.map(({ id, kind, action, changes }) => [id, kind, action, changes.map(({ path }) => path)])).toEqual(
      [
        ["4", RevisionKind.updated, undefined, ["number", "status"]],
        ["3", RevisionKind.updated, "approve", []],
        ["2", RevisionKind.created, undefined, expect.arrayContaining(["number", "status"])],
        ["1", RevisionKind.updated, "submit", []],
      ],
    )
    expect(entries[1]).toMatchObject({ step: "finance", actor: person })
    expect(entries[1]).not.toHaveProperty("reason")
    const partial = historyEntries(reviewed, revisions, { complete: false })
    expect(partial.map((entry) => entry.id)).toEqual(["4", "3", "1"])
  })

  test("a blank action or message is none: the entry stays the change it was", () => {
    const entries = historyEntries(
      reviewed,
      [
        { id: 2, at: 2, action: "", message: " ", snapshot: { ...base, number: "P-8" } },
        { id: 1, at: 1, message: "" },
      ],
      { complete: true },
    )
    expect(entries.map((entry) => historyWords(reviewed).entry(entry))).toEqual([
      "Updated · Someone",
      "Someone created the record",
    ])
  })

  test("an action's changes hide the same values a change's do", () => {
    const [entry] = historyEntries(
      reviewed,
      [{ at: 0, action: "rotate", changes: [{ path: "secret", before: "x", after: "y" }] }],
      { complete: true },
    )
    expect(entry).toMatchObject({ action: "rotate", changes: [{ path: "secret", hidden: true }] })
    expect(entry?.changes[0]).not.toHaveProperty("after")
  })

  test.each([
    ["en", "approved it", "Ana Ruiz approved it (Finance): no receipt"],
    ["es", "lo aprobó", "Ana Ruiz lo aprobó (Finance): no receipt"],
    ["de", "hat es genehmigt", "Ana Ruiz hat es genehmigt (Finance): no receipt"],
    ["fr", "l''a approuvé", "Ana Ruiz l'a approuvé (Finance) : no receipt"],
    ["pt", "aprovou-o", "Ana Ruiz aprovou-o (Finance): no receipt"],
  ] as const)("in %s, the catalog's words follow the name, with the step and the comment", (code, approved, whole) => {
    const locale = defineLocale(code, {
      base: catalogs[code],
      messages: { resources: { historyOrders: { did: { approve: approved } } } },
    })
    const words = historyWords(reviewed.in(locale))
    const entry = { actor: person, action: "historyOrders.approve", step: "finance", reason: "no receipt" }
    expect(words.summary(entry)).toBe(whole)
    expect(words.entry({ actor: person, action: "approve" })).toBe(words.entry(entry))
  })

  test("with no words of its own: the backend's message, else the action's label or its name", () => {
    const words = historyWords(reviewed)
    expect(words.entry({ actor: person, action: "approve", message: "approved step 2" })).toBe(
      "Ana Ruiz approved step 2",
    )
    expect(words.entry({ message: "attempt 7 failed" })).toBe("Someone attempt 7 failed")
    expect(words.entry({ actor: person, action: "approve" })).toBe("Aprobar · Ana Ruiz")
    expect(words.entry({ actor: person, action: "changesRequested" })).toBe("Changes requested · Ana Ruiz")
    expect(words.action("historyOrders.approve")).toBe("Aprobar")
    expect(words.summary({ actor: person, kind: RevisionKind.created, reason: "import" })).toBe(
      "Ana Ruiz created the record: import",
    )
  })

  test("a resource words who an entry with no actor is by", () => {
    const locale = defineLocale("en", {
      base: en,
      messages: { resources: { historyOrders: { history: { someone: "System" } } } },
    })
    expect(historyWords(reviewed.in(locale)).entry({ message: "closed it" })).toBe("System closed it")
  })

  test("the step has its own words in the catalog", () => {
    const locale = defineLocale("es", {
      base: es,
      messages: { resources: { historyOrders: { steps: { finance: "Finanzas" } } } },
    })
    expect(historyWords(reviewed.in(locale)).step("finance")).toBe("Finanzas")
  })

  test("the default shape reads an action, its step and its comment, and an action that names a kind as the kind", async () => {
    const fetch = () =>
      Promise.resolve(
        Response.json({
          data: [
            { id: 3, at: "2026-12-03T10:00:00Z", action: "rejected", step: "finance", actor: person, comment: "No" },
            { id: 2, at: "2026-12-02T10:00:00Z", action: "submitted", step: null, actor: person, comment: "" },
            { id: 1, at: "2026-12-01T10:00:00Z", action: "created", actor: null, message: "imported it" },
          ],
        }),
      )
    const source = restHistory({ url: () => "/log", fetch })
    const page = await source.list(1, { size: 20, position: { page: 1 } }, { signal: new AbortController().signal })
    expect(page.items).toEqual([
      { id: 3, at: "2026-12-03T10:00:00Z", action: "rejected", step: "finance", actor: person, reason: "No" },
      { id: 2, at: "2026-12-02T10:00:00Z", action: "submitted", actor: person },
      { id: 1, at: "2026-12-01T10:00:00Z", kind: RevisionKind.created, message: "imported it" },
    ])
  })
})
