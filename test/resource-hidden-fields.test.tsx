import {
  createSession,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  EditConflict,
  FormStage,
  Hidden,
  memoryRouter,
  memoryService,
  serviceError,
  ServiceErrorKind,
  SessionStatus,
  type Session,
} from "@eskais/app-sdk"
import { historyPaths, seenRecord, showsTo } from "@eskais/app-sdk/blocks"
import { defineBoard } from "@eskais/app-sdk/features"
import { defineExport, defineImport, ExportFormat } from "@eskais/app-sdk/files"
import { AuditOutcome, defineAudit } from "@eskais/app-sdk/history"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { defineSettings, memoryPreferences } from "@eskais/app-sdk/settings"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { choice, data, group, lines, number, relation, text } from "@/components/ui/fields"
import { NavSettings } from "@/components/ui/nav-settings"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceAuditLog } from "@/components/ui/resource-audit-log"
import { ResourceBoard } from "@/components/ui/resource-board"
import { ResourceConflictDialog } from "@/components/ui/resource-conflict"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceImport } from "@/components/ui/resource-import"
import { ResourceList } from "@/components/ui/resource-list"
import { ResourceRecord } from "@/components/ui/resource-record"
import { ResourceSummary } from "@/components/ui/resource-summary"
import { ResourceTable } from "@/components/ui/resource-table"

afterEach(cleanup)

type Can = () => true | Hidden

const forced = (answer: unknown): Can => (() => answer) as unknown as Can
const refuses = forced(false)
const allows: Can = () => true
const throws: Can = () => {
  throw new Error("no permissions yet")
}

const stage = defineValues({ open: "Open", done: "Done" })

function vault(can: Can) {
  const owners = defineResource("hidden-owners", {
    one: "Owner",
    other: "Owners",
    service: memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [{ id: 7, name: "secret owner" }] }),
    title: (row) => row.name,
    fields: { id: data(z.number()), name: text({ label: "Name" }) },
  })
  const rows = [
    {
      id: 1,
      name: "Box",
      stage: "open" as const,
      pin: "secret pin",
      owner: { id: 7, name: "secret owner" },
      place: { city: "Lugo", door: "secret door" },
      parts: [{ id: 1, part: "Lid", price: "secret price" }],
      notes: [{ id: 1, note: "secret note" }],
    },
  ]
  const summary = z.object({ count: z.number(), owed: z.string(), kept: z.string() })
  const boxes = defineResource("hidden-boxes", {
    one: "Box",
    other: "Boxes",
    service: memoryService(
      z.object({
        id: z.number(),
        name: z.string(),
        stage: z.enum(["open", "done"]),
        pin: z.string(),
        owner: z.object({ id: z.number(), name: z.string() }),
        place: z.object({ city: z.string(), door: z.string() }),
        parts: z.array(z.object({ id: z.number(), part: z.string(), price: z.string() })),
        notes: z.array(z.object({ id: z.number(), note: z.string() })),
      }),
      { rows, summary: () => ({ count: 1, owed: "secret owed", kept: "secret kept" }) },
    ),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", filter: true }),
      stage: choice(stage, { label: "Stage" }),
      pin: text({ label: "Secret pin", filter: true, sortable: true, can }),
      owner: relation(() => owners, { label: "Secret owner", show: "name", input: "owner_id", filter: true, can }),
      place: group({ city: text({ label: "City" }), door: text({ label: "Secret door", can }) }, { label: "Place" }),
      parts: lines(
        { id: data(z.number()), part: text({ label: "Part" }), price: text({ label: "Secret price", can }) },
        { label: "Parts" },
      ),
      notes: lines({ id: data(z.number()), note: text({ label: "Secret note" }) }, { label: "Secret notes", can }),
    },
    summary: {
      schema: summary,
      stats: { count: number({ label: "Boxes held" }), owed: text({ label: "Secret owed", can }) },
      totals: { pin: "kept" },
    },
  })
  return { boxes, row: rows[0]! }
}

const english = defineLocale("en", { base: en })
const user = { id: "ana", name: "Ana" }
const person = createSession({ user })

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/hidden-boxes")}
      app={defineApp({ me: () => Promise.resolve(user), locales: [english] })}
    >
      {children}
    </DataLayer>
  )
}

const secrets = /secret/iu
const page = () => document.body.innerHTML

type Surface = {
  /** What it shows everyone, once it's ready. */
  readonly ready: RegExp | string
  readonly draw: (shop: ReturnType<typeof vault>, can: Can) => ReactNode
}

const surfaces: Readonly<Record<string, Surface>> = {
  "a table, its filters, its columns and its totals": {
    ready: "Lid",
    draw: ({ boxes }) => (
      <ResourceTable resource={boxes} columns={["name", "pin", "owner", "place", "parts", "notes"]} />
    ),
  },
  "a list": { ready: "Box", draw: ({ boxes }) => <ResourceList resource={boxes} /> },
  "a record's values": { ready: "Lugo", draw: ({ boxes, row }) => <ResourceRecord resource={boxes} row={row} /> },
  "a record's page": { ready: "Lugo", draw: ({ boxes }) => <ResourceDetail resource={boxes} id={1} /> },
  "a create form": { ready: "City", draw: ({ boxes }) => <ResourceForm resource={boxes} draft={false} /> },
  "an edit form": { ready: "City", draw: ({ boxes }) => <ResourceForm resource={boxes} id={1} draft={false} /> },
  "a board's cards": {
    ready: "Lugo",
    draw: ({ boxes }) => (
      <ResourceBoard board={defineBoard(boxes, { groupBy: "stage", card: ["pin", "owner", "place", "notes"] })} />
    ),
  },
  "the figures, the totals and the sentence of a summary": {
    ready: "Boxes held",
    draw: ({ boxes }) => (
      <ResourceSummary resource={boxes} summary={{ count: 1, owed: "secret owed", kept: "secret kept" }} totals />
    ),
  },
  "an edit conflict": {
    ready: /Lugo/u,
    draw: ({ boxes, row }) => (
      <ResourceConflictDialog
        resource={boxes}
        id={1}
        conflict={
          new EditConflict(serviceError(ServiceErrorKind.conflict, "Saved first."), {
            base: row,
            mine: { name: "Mine", pin: "secret mine", place: { city: "Vigo", door: "secret mine" } },
            current: { ...row, name: "Theirs", pin: "secret theirs", place: { city: "Lugo", door: "secret theirs" } },
          })
        }
        onResolved={() => {}}
        onDismiss={() => {}}
      />
    ),
  },
  "an action's form": {
    ready: "Reason",
    draw: ({ boxes }, can) => (
      <ActionForm
        action={defineAction(boxes, {
          id: "boxes.audit",
          label: "Audit",
          scope: "global",
          input: { reason: text({ label: "Reason" }), code: text({ label: "Secret code", can }) },
          run: () => Promise.resolve({}),
        })}
      />
    ),
  },
  "a settings screen": {
    ready: "Theme",
    draw: (_shop, can) => (
      <NavSettings
        settings={defineSettings({
          id: "hidden-settings",
          fields: { theme: text({ label: "Theme" }), key: text({ label: "Secret key", can }) },
          defaults: { theme: "plain", key: "secret default" },
          storage: memoryPreferences(),
          crossTab: false,
        })}
      />
    ),
  },
}

const settled = () => new Promise((done) => setTimeout(done))

describe("a field whose `can` answers false, past the types, is on no surface", () => {
  test.each(Object.entries(surfaces))("%s", async (_name, { ready, draw }) => {
    render(<Layer>{draw(vault(refuses), refuses)}</Layer>)
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0)
    await settled()
    expect(page()).not.toMatch(secrets)
  })

  test.each(Object.entries(surfaces))("and on %s for who `can` allows", async (_name, { ready, draw }) => {
    render(<Layer>{draw(vault(allows), allows)}</Layer>)
    expect((await screen.findAllByText(ready)).length).toBeGreaterThan(0)
    await waitFor(() => expect(page()).toMatch(secrets))
  })

  test("the import's columns", async () => {
    const pointer = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { boxes } = vault(refuses)
    render(
      <Layer>
        <ResourceImport importer={defineImport(boxes)} />
      </Layer>,
    )
    await screen.findByRole("button", { name: "Import file" })
    await waitFor(() => expect(screen.getByRole("button", { name: "Import file" }).ariaDisabled).toBeNull())
    await pointer.click(screen.getByRole("button", { name: "Import file" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).not.toMatch(secrets)
    const file = new File(["Name,Secret pin\nNew,1234"], "boxes.csv", { type: "text/csv" })
    await pointer.upload(dialog.querySelector<HTMLInputElement>('input[type="file"]')!, file)
    const wanted = await screen.findByRole("combobox", { name: /Secret pin/u })
    expect(wanted.textContent).not.toMatch(secrets)
  })

  test("the audit log", async () => {
    const { boxes } = vault(refuses)
    const audit = defineAudit({ resources: [boxes] })
    const input = { name: "Box", pin: "secret pin", place: { city: "Lugo", door: "secret door" } }
    await audit.record({ operation: "create", outcome: AuditOutcome.done, resource: boxes.key, input, session: person })
    render(
      <Layer>
        <ResourceAuditLog audit={audit} />
      </Layer>,
    )
    await screen.findByText(/name: Box/u)
    expect(page()).not.toMatch(/secret (?:pin|door)/u)
    expect(page()).toContain("Lugo")
  })

  test("a file, a history and what an agent reads", () => {
    const { boxes, row } = vault(refuses)
    const file = defineExport(boxes, { formats: [ExportFormat.csv], columns: ["name", "pin", "owner", "notes"] })
    expect(file.columns({ session: person }).map(({ key }) => key)).toEqual(["name"])
    const { hidden } = historyPaths(boxes, { session: person })
    expect([...hidden]).toEqual(
      expect.arrayContaining(["pin", "owner", "owner_id", "place.door", "parts.price", "notes"]),
    )
    expect(JSON.stringify(seenRecord(boxes, row, person))).not.toMatch(secrets)
    expect(boxes.summary({ session: person })?.shown({ count: 1, owed: "secret owed", kept: "secret kept" })).toEqual({
      count: 1,
    })
  })
})

describe("only `true` shows a field", () => {
  const answers: readonly [string, Can][] = [
    ["false", refuses],
    ["nothing", forced(undefined)],
    ["a reason", forced({ allowed: false, reason: "Not yours" })],
    ["an allowed reason", forced({ allowed: true })],
    ["a sentence", forced("Not yours")],
    ["a promise", forced(Promise.resolve(true))],
    ["Hidden", () => Hidden],
    ["a throw", throws],
  ]
  test.each(answers)("not %s", (_name, can) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    expect(showsTo(can, person)).toBe(false)
    expect(JSON.stringify(seenRecord(vault(can).boxes, vault(can).row, person))).not.toMatch(secrets)
    warn.mockRestore()
  })

  test("nor `true` while who's signed in loads or failed to, and a permission is no one's without a session", () => {
    for (const status of [SessionStatus.loading, SessionStatus.failed]) {
      const waiting: Session = { ...person, status }
      expect(showsTo(allows, waiting)).toBe(false)
    }
    expect(showsTo(({ has }) => has("boxes.pin") || Hidden, undefined)).toBe(false)
    expect(showsTo(undefined, undefined)).toBe(true)
  })
})

test("who sees a field and can't change it is `locked`, asked with their permissions", () => {
  const boxes = defineResource("locked-boxes", {
    one: "Box",
    other: "Boxes",
    service: memoryService(z.object({ id: z.number(), name: z.string() }), { rows: [] }),
    title: (row) => row.name,
    fields: { id: data(z.number()), name: text({ label: "Name" }) },
    locked: { name: (_values, { has, user: asking }) => !has("boxes.name") || asking === null },
  })
  const [name] = boxes.formFields(FormStage.edit)
  const lockedFor = (session: Session | undefined) => name?.readOnly(undefined, { row: undefined, values: {}, session })
  expect(lockedFor(person)).toBe(true)
  expect(lockedFor(undefined)).toBe(true)
  expect(lockedFor(createSession({ user, permissions: ["boxes.name"] }))).toBe(false)
})
