import {
  createSession,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  defineView,
  Hidden,
  memoryRouter,
  memoryService,
  SessionStatus,
  type Session,
} from "@eskais/app-sdk"
import { isNamedTo, seenRecord } from "@eskais/app-sdk/blocks"
import { defineSearch } from "@eskais/app-sdk/features"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import type { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ComponentType, ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, lines, number, relation, text } from "@/components/ui/fields"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import { ResourceAgent } from "@/components/ui/resource-agent"
import { ResourceTable } from "@/components/ui/resource-table"

import {
  Brings,
  clerk as unpermitted,
  manager as permitted,
  namedShop,
  permissionClient,
  PermissionLayer,
  relatedShop,
  type Person,
} from "./fixtures/related-permission"
import { loadedQueries } from "./loaded-queries"

const PENDING = "pending"

type RootProps = { handle?: object }

const { calls, watched } = vi.hoisted(() => {
  const seen = { answers: [] as Promise<unknown>[] }
  const watch = (handle: object) =>
    new Proxy(handle, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key)
        if (typeof value !== "function") return value
        return (...args: unknown[]) => {
          const result: unknown = Reflect.apply(value, target, args)
          if (result instanceof Promise) seen.answers.push(result)
          return result
        }
      },
    })
  return { calls: seen, watched: watch }
})

// Spec: the bridge answers "pending" for a promise, so what an async action resolves with is read where it's made.
vi.mock("@ui-sdk/react/primitive", async (original) => {
  const real = await original<typeof import("@ui-sdk/react/primitive")>()
  const createParts = (...args: Parameters<typeof real.createParts>) => {
    const parts = real.createParts(...args) as Record<string, ComponentType<RootProps>>
    const Root = parts.Root
    if (!Root) return parts
    return {
      ...parts,
      Root: ({ handle, ...props }: RootProps) => (
        <Root {...props} {...(handle === undefined ? {} : { handle: watched(handle) })} />
      ),
    }
  }
  return { ...real, createParts }
})

afterEach(cleanup)

const agent = createAgent({ allow: () => true })

async function act(label: string, action: string, ...args: unknown[]) {
  const isHere = () => agent.snapshot().some((entry) => entry.label === label && !entry.offPage)
  const untilHere = () => {
    if (!isHere()) throw new Error(`Nothing named ${label} is offered to agents.`)
  }
  if (!isHere()) await waitFor(untilHere)
  const entry = agent
    .snapshot()
    .findLast((item) => item.label === label && !item.offPage && item.actions.includes(action))!
  // Spec: a list of its own, so what a test that ran out of time still does can't take this one's answer.
  const answers: Promise<unknown>[] = []
  calls.answers = answers
  const result = await agent.act({ steps: [{ ref: entry.ref, action, args }] })
  const given = result.steps[0]?.result
  return {
    ok: result.ok,
    error: result.error?.message,
    result: given === PENDING ? await answers.at(-1) : given,
  }
}

const english = defineLocale("en", { base: en })
const seesSalary = ({ has }: { has: (permission: string) => boolean }) => has("people.salary") || Hidden

function office() {
  const teams = defineResource("seen-teams", {
    one: "Team",
    other: "Teams",
    service: memoryService(z.object({ id: z.number(), name: z.string(), budget: z.number() }), {
      rows: [{ id: 5, name: "Core", budget: 900_000 }],
    }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name" }),
      budget: number({ label: "Budget", can: seesSalary }),
    },
  })
  const person = z.object({
    id: z.number(),
    name: z.string(),
    salary: z.number(),
    risk: z.string(),
    team: z.object({ id: z.number(), name: z.string(), budget: z.number() }),
    jobs: z.array(z.object({ id: z.number(), role: z.string(), rate: z.number(), score: z.number() })),
  })
  const service = memoryService(person, {
    rows: [
      {
        id: 1,
        name: "Ana",
        salary: 52_000,
        risk: "high",
        team: { id: 5, name: "Core", budget: 900_000 },
        jobs: [{ id: 1, role: "Lead", rate: 80, score: 3 }],
      },
    ],
  })
  const people = defineResource("seen-people", {
    one: "Person",
    other: "People",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", filter: true, sortable: true }),
      salary: number({ label: "Salary", filter: true, sortable: true, can: seesSalary, column: { editable: true } }),
      risk: data(z.string()),
      team: relation(() => teams, { label: "Team", show: "name", input: "team_id" }),
      jobs: lines(
        {
          id: data(z.number()),
          role: text({ label: "Role" }),
          rate: number({ label: "Rate", can: seesSalary }),
          score: data(z.number()),
        },
        { label: "Jobs", column: false },
      ),
    },
  })
  const review = defineAction(people, { id: "people.review", label: "Review", run: (row) => Promise.resolve(row) })
  return { people, review, service }
}

const user = { id: "ana", name: "Ana" }
const clerk = { user, permissions: [] as string[] }
const manager = { user, permissions: ["people.salary"] }

type User = typeof clerk

const answered = (person: User) => () => Promise.resolve(person)
const unanswered = () => new Promise<User>(() => {})

/** Who is signed in: known from the first render, or once the app's `me` answers. */
type SignedIn = { user: User } | { me: () => Promise<User> }

type LayerProps = { signedIn: SignedIn; client?: QueryClient; children: ReactNode }

function Layer({ signedIn, client = permissionClient(), children }: LayerProps) {
  const isKnown = "user" in signedIn
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/seen-people")}
      app={defineApp({ ...(isKnown ? {} : signedIn), locales: [english] })}
      {...(isKnown ? signedIn : {})}
    >
      {children}
    </DataLayer>
  )
}

async function openTable(signedIn: SignedIn) {
  const shop = office()
  const client = permissionClient()
  render(
    <Layer client={client} signedIn={signedIn}>
      <ResourceTable resource={shop.people} view={defineView(shop.people)} rowActions={false} />
    </Layer>,
  )
  await loadedQueries(client)
  await screen.findByText("Ana")
  return shop
}

/** What a list offers agents of its records, without drawing the list. */
function openRecords(signedIn: SignedIn, client?: QueryClient) {
  const shop = office()
  render(
    <Layer client={client} signedIn={signedIn}>
      <ResourceAgent resource={shop.people} exporter={false} />
      <ResourceActionAgent action={shop.review} resource={shop.people} />
    </Layer>,
  )
  return shop
}

const unseenRow = {
  id: 1,
  name: "Ana",
  team: { id: 5, name: "Core" },
  jobs: [{ id: 1, role: "Lead" }],
}
const seenRow = {
  ...unseenRow,
  salary: 52_000,
  team: { id: 5, name: "Core", budget: 900_000 },
  jobs: [{ id: 1, role: "Lead", rate: 80 }],
}

describe("an agent reads what the person sees and no more", () => {
  test("the person whose `can` allows it reads it, and never what is `data`", async () => {
    const client = permissionClient()
    openRecords({ me: answered(manager) }, client)
    await loadedQueries(client)
    expect((await act("People records", "list", {})).result).toHaveProperty("rows", [seenRow])
  })

  test("a record", async () => {
    openRecords({ user: clerk })
    const { result } = await act("People records", "get", { id: 1 })
    expect(result).toEqual({ ...unseenRow, related: { team: "Core" } })
  })

  test("what a create and an update answer", async () => {
    openRecords({ user: clerk })
    const saved = await act("People records", "update", { id: 1, values: { name: "Bea" } })
    expect(saved.error).toBeUndefined()
    expect(saved.result).toEqual({ ...unseenRow, name: "Bea" })
  })

  test("an action's answer", async () => {
    const { review } = openRecords({ user: clerk })
    const ran = await act(review.id, "run", { target: { id: 1 } })
    expect(ran.error).toBeUndefined()
    expect(ran.result).toEqual({ ...unseenRow, risk: undefined })
  })

  test("the app's search", async () => {
    const { people } = office()
    const search = defineSearch({ resources: [people] })
    const found = async (person: User) =>
      (await search.query("Ana", { session: createSession({ user: person }) })).hits.map(({ row }) => row)
    expect(await found(clerk)).toEqual([unseenRow])
    expect(await found(manager)).toEqual([seenRow])
  })

  test("a list's rows, with their relation's and their lines' fields", async () => {
    await openTable({ user: clerk })
    const { result } = await act("People records", "list", {})
    expect(result).toMatchObject({ total: 1 })
    expect(result).toHaveProperty("rows", [unseenRow])
  })
})

describe("naming a hidden field is refused as a name that isn't there", () => {
  const asks: [string, string, unknown[]][] = [
    ["People records", "list", [{ filter: { salary: { op: "gte", value: 50_000 } } }]],
    ["People records", "list", [{ sort: [{ field: "salary", direction: "asc" }] }]],
    ["People records", "export", [{ format: "csv", columns: ["name", "salary"] }]],
    ["People records", "update", [{ id: 1, values: { salary: 1 } }]],
    ["People records", "create", [{ values: { name: "Bea", salary: 1 } }]],
    ["Remove people", "remove", [{ query: { salary: { op: "gte", value: 50_000 } } }]],
    ["People list", "filter", ["salary", { op: "gte", value: 50_000 }]],
    ["People list", "sort", ["salary", "asc"]],
    ["People list", "link", [{ filter: { salary: { op: "gte", value: 50_000 } } }]],
    ["People list", "link", [{ sort: [{ field: "salary", direction: "asc" }] }]],
    ["People list", "editCell", [1, "salary", 1]],
  ]
  test.each(asks)("%s: %s %j", async (label, action, args) => {
    const { service } = label === "People list" ? await openTable({ user: clerk }) : openRecords({ user: clerk })
    const asked = await act(label, action, ...args)
    expect(asked).toMatchObject({ ok: false, error: expect.stringContaining("salary") })
    expect(service.rows()).toMatchObject([{ name: "Ana", salary: 52_000 }])
  })

  test("and answered for the person who sees it", async () => {
    openRecords({ user: manager })
    const listed = await act("People records", "list", {
      filter: { salary: { op: "gte", value: 50_000 } },
      sort: [{ field: "salary", direction: "asc" }],
    })
    expect(listed.result).toMatchObject({ rows: [{ salary: 52_000 }] })
  })

  test("and a list sorts by it for the person who sees it", async () => {
    await openTable({ user: manager })
    expect((await act("People list", "sort", "salary", "asc")).ok).toBe(true)
  })
})

test("while who's signed in loads, a field with a `can` counts as hidden", () => {
  const { people } = office()
  const loading: Session = { ...createSession({ user: manager }), status: SessionStatus.loading }
  const [row] = office().service.rows()
  expect(seenRecord(people, row, loading)).toEqual(unseenRow)
  expect(isNamedTo(people, "salary", loading)).toBe(false)
  expect(isNamedTo(people, "jobs.rate", loading)).toBe(false)
  expect(isNamedTo(people, "name", loading)).toBe(true)
})

test("while who's signed in loads, an agent's list leaves it out", async () => {
  const { people } = office()
  render(
    <Layer signedIn={{ me: unanswered }}>
      <ResourceTable resource={people} view={defineView(people)} rowActions={false} />
    </Layer>,
  )
  const asked = await act("People records", "list", {})
  expect(asked.result).toHaveProperty("rows", [unseenRow])
})

describe.each(Object.values(Brings))(
  "a related record is read by its own fields' `can` (the row brings the %s)",
  (brings) => {
    const openOrders = async (person: Person) => {
      const client = permissionClient()
      render(
        <PermissionLayer queryClient={client} person={person}>
          <ResourceTable resource={relatedShop(brings)} />
        </PermissionLayer>,
      )
      await loadedQueries(client)
      await screen.findByText("PO-1")
      await screen.findByText("Lince")
    }
    const file = { format: "csv", columns: ["number", "customer.email", "customer.country.name"] }

    test("list, get and export", async () => {
      await openOrders(unpermitted)
      const answers = [await act("Orders records", "list", {}), await act("Orders records", "get", { id: 1 })]
      expect(answers.map(({ ok }) => ok)).toEqual([true, true])
      expect(JSON.stringify(answers)).toContain("Lince")
      expect(JSON.stringify(answers)).not.toContain("secret")
      expect(JSON.stringify(await act("Orders records", "export", file))).not.toContain("secret")
      expect(JSON.stringify(agent.snapshot())).not.toMatch(/secret/u)
    })

    test.each(["customer.email", "customer.country.name"])("%s can't be sorted or exported by", async (field) => {
      await openOrders(unpermitted)
      const sort = [{ field, direction: "asc" }]
      const refused = { ok: false, error: expect.stringContaining(field) }
      expect(await act("Orders records", "list", { sort })).toMatchObject(refused)
      expect(await act("Orders records", "export", { format: "csv", columns: ["number", field] })).toMatchObject(
        refused,
      )
      expect(await act("Orders list", "sort", field, "asc")).toMatchObject(refused)
    })

    test("the person who sees it reads it", async () => {
      await openOrders(permitted)
      vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:orders" }))
      const exported = await act("Orders records", "export", file)
      expect(JSON.stringify(exported)).toContain("secret country")
      expect((await act("Orders records", "list", { sort: [{ field: "customer.email", direction: "asc" }] })).ok).toBe(
        true,
      )
    })
  },
)

describe.each(Object.values(Brings))(
  "a related record whose name the person doesn't see (the row brings the %s)",
  (brings) => {
    const relationKey = brings === Brings.record ? "client" : "clientId"
    const openInvoices = async (person: Person) => {
      const client = permissionClient()
      render(
        <PermissionLayer queryClient={client} person={person}>
          <ResourceTable resource={namedShop(brings)} view={defineView(namedShop(brings))} rowActions={false} />
        </PermissionLayer>,
      )
      await loadedQueries(client)
      await screen.findByText("INV-1")
    }

    test("reads as hidden in a list, a record and an export", async () => {
      vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:invoices" }))
      await openInvoices(unpermitted)
      const got = await act("Invoices records", "get", { id: 1 })
      expect(got.result).toMatchObject({ related: { client: "Hidden" } })
      const exported = await act("Invoices records", "export", { format: "csv" })
      expect(JSON.stringify(exported)).toContain("Hidden")
      expect(JSON.stringify(exported)).not.toMatch(/7041|CUS-1/u)
      const answers = [got, await act("Invoices records", "list", {}), exported, agent.snapshot()]
      expect(JSON.stringify(answers)).not.toContain("secret")
      vi.unstubAllGlobals()
    })

    const sort = [{ field: relationKey, direction: "asc" }]

    test("can't be sorted by", async () => {
      await openInvoices(unpermitted)
      const refused = { ok: false, error: expect.stringContaining(relationKey) }
      expect(await act("Invoices records", "list", { sort })).toMatchObject(refused)
      expect(await act("Invoices list", "sort", relationKey, "asc")).toMatchObject(refused)
    })

    test("can be sorted by, and is named, for who sees it", async () => {
      await openInvoices(permitted)
      expect((await act("Invoices records", "list", { sort })).ok).toBe(true)
      expect((await act("Invoices records", "get", { id: 1 })).result).toMatchObject({
        related: { client: "secret client" },
      })
    })
  },
)
