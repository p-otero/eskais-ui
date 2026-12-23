import { QueryClient } from "@tanstack/react-query"
import { act, render, renderHook, screen, waitFor } from "@testing-library/react"
import { useState, useSyncExternalStore, type ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineResource,
  HttpMethod,
  memoryRouter,
  restService,
  textField,
  type Session,
} from "../../src/index.ts"
import { defineLive, LiveEventType, type LiveSink } from "../../src/entry/live.ts"
import { defineTenant, TenantLocation } from "../../src/entry/settings.ts"
import { tenantOf } from "../../src/session/scope.ts"
import { DataLayer, useResourceList, useResourceMutations } from "../../src/react/index.ts"
import { useLive } from "../../src/react/entry/live.ts"
import { useSession } from "../../src/react/data-layer.tsx"
import { useTenant } from "../../src/react/entry/settings.ts"
import { allowed, denied } from "../decisions.ts"

const order = z.object({ id: z.number(), tenant: z.string(), title: z.string() })
type Order = z.infer<typeof order>

type Pending = {
  tenant: string | null
  url: string
  method: string
  signal: AbortSignal
  answer(rows: unknown): void
}

function backend() {
  const pending: Pending[] = []
  const fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init?.signal ?? new AbortController().signal
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
      pending.push({
        tenant: new Headers(init?.headers).get("x-tenant-id"),
        url: String(input),
        method: init?.method ?? "GET",
        signal,
        answer: (rows) => resolve(Response.json(rows)),
      })
    })
  const take = (tenant: string, method = "GET") => {
    const index = pending.findIndex((entry) => entry.tenant === tenant && entry.method === method)
    if (index === -1) throw new Error(`no ${method} pending for ${tenant}`)
    return pending.splice(index, 1)[0]!
  }
  return { fetch, pending, take }
}

const rowsOf = (tenant: string) => [
  { id: 1, tenant, title: `${tenant} order 1` },
  { id: 2, tenant, title: `${tenant} order 2` },
]

const app = defineApp()
const member = { id: "u1" }

function liveTenant(initial: string) {
  let tenant = initial
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  function Layer({ client, children }: { client: QueryClient; children: ReactNode }) {
    const active = useSyncExternalStore(subscribe, () => tenant)
    return (
      <DataLayer client={client} app={app} user={member} tenant={active}>
        {children}
      </DataLayer>
    )
  }
  return {
    Layer,
    switchTo(next: string) {
      tenant = next
      for (const listener of listeners) listener()
    },
  }
}

const tenants = defineTenant({
  location: { kind: TenantLocation.session },
  list: () =>
    Promise.resolve([
      { id: "acme", name: "Acme" },
      { id: "globex", name: "Globex" },
    ]),
})

function setup() {
  const server = backend()
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: restService<Order, number>("/api/orders", { fetch: server.fetch, tenant: tenants }),
    title: (row) => row.title,
    fields: {
      id: data(z.number()),
      tenant: textField(),
      title: textField(),
    },
  })
  const frames: { tenant: string | undefined; rows: string[] }[] = []
  function Orders() {
    const session = useSession()
    const list = useResourceList(orders)
    const shown = list.rows.map((row) => row.tenant)
    frames.push({ tenant: tenantOf(session), rows: shown })
    return (
      <ul aria-label="Orders">
        {list.rows.map((row) => (
          <li key={row.id}>{row.title}</li>
        ))}
      </ul>
    )
  }
  return { server, orders, frames, Orders }
}

function expectNoLeak(frames: readonly { tenant: string | undefined; rows: readonly string[] }[]) {
  const leaks = frames.filter((frame) => frame.rows.some((tenant) => tenant !== frame.tenant))
  expect(leaks).toEqual([])
}

describe("switching tenants mid-request never shows the other tenant's rows", () => {
  test("a list in flight is cancelled, its late answer dropped, and no frame mixes tenants", async () => {
    const { server, frames, Orders } = setup()
    const live = liveTenant("acme")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <live.Layer client={client}>
        <Orders />
      </live.Layer>,
    )
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("acme").answer(rowsOf("acme")))
    await screen.findByText("acme order 1")

    act(() => {
      void client.invalidateQueries({ queryKey: ["app-sdk"] })
    })
    await waitFor(() => expect(server.pending.some((entry) => entry.tenant === "acme")).toBe(true))
    const stale = server.pending.find((entry) => entry.tenant === "acme")!
    act(() => live.switchTo("globex"))
    await waitFor(() => expect(stale.signal.aborted).toBe(true))
    expect(screen.queryByText("acme order 1")).toBeNull()

    stale.answer(rowsOf("acme"))
    await waitFor(() => expect(server.pending.some((entry) => entry.tenant === "globex")).toBe(true))
    act(() => server.take("globex").answer(rowsOf("globex")))
    await screen.findByText("globex order 1")
    expect(screen.queryByText(/acme/u)).toBeNull()
    expectNoLeak(frames)
    expect(frames.some((frame) => frame.tenant === "globex" && frame.rows.length === 0)).toBe(true)
  })

  test("switching back reads again instead of showing what the tenant read before", async () => {
    const { server, frames, Orders } = setup()
    const live = liveTenant("acme")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    render(
      <live.Layer client={client}>
        <Orders />
      </live.Layer>,
    )
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("acme").answer(rowsOf("acme")))
    await screen.findByText("acme order 1")
    act(() => live.switchTo("globex"))
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("globex").answer(rowsOf("globex")))
    await screen.findByText("globex order 1")
    act(() => live.switchTo("acme"))
    expect(screen.queryByText(/order/u)).toBeNull()
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("acme").answer(rowsOf("acme")))
    await screen.findByText("acme order 1")
    expectNoLeak(frames)
  })

  test("a save that answers after the switch never writes into the new tenant's rows", async () => {
    const { server, orders, frames, Orders } = setup()
    const live = liveTenant("acme")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    let save: ReturnType<typeof useResourceMutations<Order, number, Record<string, unknown>>> | undefined
    function Saver() {
      save = useResourceMutations(orders)
      return null
    }
    render(
      <live.Layer client={client}>
        <Orders />
        <Saver />
      </live.Layer>,
    )
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("acme").answer(rowsOf("acme")))
    await screen.findByText("acme order 1")
    const saving = save!.update(1, { title: "acme renamed" })
    await waitFor(() => expect(server.pending.some((entry) => entry.method === HttpMethod.patch)).toBe(true))
    const patch = server.take("acme", HttpMethod.patch)
    act(() => live.switchTo("globex"))
    await waitFor(() => expect(server.pending.some((entry) => entry.tenant === "globex")).toBe(true))
    act(() => server.take("globex").answer(rowsOf("globex")))
    await screen.findByText("globex order 1")
    if (!patch.signal.aborted) patch.answer({ id: 1, tenant: "acme", title: "acme renamed" })
    await saving.catch(() => undefined)
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(screen.queryByText("acme renamed")).toBeNull()
    expect(screen.getByText("globex order 1")).toBeTruthy()
    expectNoLeak(frames)
  })

  test("a live subscription reopens in the new tenant, and the old one's events are dropped", async () => {
    const { server, orders, frames, Orders } = setup()
    const sinks: { tenant: string | undefined; sink: LiveSink<Order, number>; signal: AbortSignal }[] = []
    const live = defineLive(orders, {
      subscribe(sink, context) {
        sinks.push({ tenant: context.session?.tenant, sink, signal: context.signal })
        sink.ready()
      },
    })
    function Live() {
      useLive(live)
      return null
    }
    const session = liveTenant("acme")
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    render(
      <session.Layer client={client}>
        <Orders />
        <Live />
      </session.Layer>,
    )
    await waitFor(() => expect(server.pending).toHaveLength(1))
    act(() => server.take("acme").answer(rowsOf("acme")))
    await screen.findByText("acme order 1")
    expect(sinks.map((entry) => entry.tenant)).toEqual(["acme"])

    act(() => session.switchTo("globex"))
    await waitFor(() => expect(sinks.map((entry) => entry.tenant)).toEqual(["acme", "globex"]))
    expect(sinks[0]!.signal.aborted).toBe(true)
    await waitFor(() => expect(server.pending.some((entry) => entry.tenant === "globex")).toBe(true))
    act(() => server.take("globex").answer(rowsOf("globex")))
    await screen.findByText("globex order 1")
    act(() => sinks[0]!.sink.emit({ type: LiveEventType.updated, row: { id: 1, tenant: "acme", title: "acme live" } }))
    expect(screen.queryByText("acme live")).toBeNull()
    act(() =>
      sinks[1]!.sink.emit({ type: LiveEventType.updated, row: { id: 1, tenant: "globex", title: "globex live" } }),
    )
    await screen.findByText("globex live")
    expectNoLeak(frames)
  })
})

describe("useTenant", () => {
  test("switchTo stops the reads in flight, runs switch and lands on the tenant's page", async () => {
    const router = memoryRouter("/t/acme/orders/7?tab=lines")
    const change = vi.fn((_id: string, _context: { session?: Session | undefined }) => Promise.resolve())
    const pathTenants = defineTenant({
      location: { kind: TenantLocation.path },
      list: () =>
        Promise.resolve([
          { id: "acme", name: "Acme" },
          { id: "globex", name: "Globex" },
          { id: "initech", name: "Initech" },
        ]),
      switch: change,
      canSwitch: (tenant) => tenant.id !== "initech" || { allowed: false, reason: "Initech is suspended." },
    })
    const client = new QueryClient()
    const cancel = vi.spyOn(client, "cancelQueries")
    function Wrapper({ children }: { children: ReactNode }) {
      const path = useSyncExternalStore(router.subscribe, () => router.location().pathname)
      const tenant = pathTenants.fromUrl(path)
      return (
        <DataLayer client={client} app={app} user={member} tenant={tenant} router={router}>
          {children}
        </DataLayer>
      )
    }
    const { result } = renderHook(() => useTenant(pathTenants), { wrapper: Wrapper })
    expect(result.current.checkSwitch("globex")).toEqual(denied("Loading workspaces…"))
    await waitFor(() => expect(result.current.tenants).toHaveLength(3))
    expect(result.current.active).toEqual({ id: "acme", name: "Acme" })
    expect(await result.current.switchTo("initech")).toEqual(denied("Initech is suspended."))
    expect(await result.current.switchTo("umbrella")).toEqual(denied("no workspace is named umbrella"))
    expect(change).not.toHaveBeenCalled()
    expect(await result.current.switchTo("acme")).toEqual(allowed)
    expect(router.entries).toHaveLength(1)

    await act(async () => {
      expect(await result.current.switchTo("Globex")).toEqual(allowed)
    })
    expect(cancel).toHaveBeenCalledWith({ queryKey: ["app-sdk"] })
    expect(change.mock.calls.map(([id, context]) => [id, context.session?.tenant])).toEqual([["globex", "acme"]])
    expect(router.location().pathname).toBe("/t/globex/")
    await waitFor(() => expect(result.current.activeId).toBe("globex"))
    expect(result.current.tenants).toHaveLength(3)
  })

  test("create refuses without create, and adds the new tenant to the list", async () => {
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer client={client} app={app} user={member} tenant="acme" router={memoryRouter("/")}>
        {children}
      </DataLayer>
    )
    const { result } = renderHook(() => useTenant(tenants), { wrapper })
    await waitFor(() => expect(result.current.tenants).toHaveLength(2))
    expect(result.current.checkCreate()).toEqual(denied("this app doesn't create workspaces"))
    await expect(result.current.create({ name: "Initech" })).rejects.toThrow(
      "create isn't available: this app doesn't create workspaces.",
    )

    const known = [{ id: "acme", name: "Acme" }]
    const making = defineTenant({
      id: "making",
      location: { kind: TenantLocation.session },
      list: () => Promise.resolve([...known]),
      create: (input) => {
        const created = { id: "initech", name: input.name }
        known.push(created)
        return Promise.resolve(created)
      },
    })
    const made = renderHook(() => useTenant(making), { wrapper })
    await waitFor(() => expect(made.result.current.tenants).toHaveLength(1))
    await act(async () => {
      expect(await made.result.current.create({ name: "Initech" })).toEqual({ id: "initech", name: "Initech" })
    })
    await waitFor(() => expect(made.result.current.tenants?.map((tenant) => tenant.id)).toContain("initech"))
  })

  test("the user's tenants stay listed across a switch: they're the person's, not the tenant's", async () => {
    const list = vi.fn(() =>
      Promise.resolve([
        { id: "acme", name: "Acme" },
        { id: "globex", name: "Globex" },
      ]),
    )
    const listing = defineTenant({ location: { kind: TenantLocation.session }, list })
    const client = new QueryClient()
    const live = liveTenant("acme")
    function Probe() {
      const state = useTenant(listing)
      const [seen] = useState(() => new Set<number>())
      seen.add(state.tenants?.length ?? 0)
      return <p>{`${state.activeId ?? ""}:${state.tenants?.length ?? "…"}`}</p>
    }
    render(
      <live.Layer client={client}>
        <Probe />
      </live.Layer>,
    )
    await screen.findByText("acme:2")
    act(() => live.switchTo("globex"))
    expect(screen.getByText("globex:2")).toBeTruthy()
    expect(list).toHaveBeenCalledTimes(1)
  })
})
