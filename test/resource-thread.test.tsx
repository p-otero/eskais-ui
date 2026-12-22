import {
  DecisionKind,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  RefusalKind,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
} from "@eskais/app-sdk"
import {
  defineThread,
  ThreadAuthorRole,
  ThreadMessageKind,
  type ThreadMessage,
  type ThreadPost,
  type ThreadQuery,
  type ThreadSource,
} from "@eskais/app-sdk/features"
import { isPagePosition } from "@eskais/app-sdk/blocks"
import { DataLayer, useResource } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text as textField, choice } from "@/components/ui/fields"
import { ResourceThread, ResourceThreadComposer } from "@/components/ui/resource-thread"
import { resourceThread, type ResourceThreadHandle } from "@/components/ui/resource-thread-primitive"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()

afterEach(cleanup)

const ticket = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(["open", "pending", "closed"]),
})
type Ticket = z.infer<typeof ticket>

const current: Ticket = { id: 1, number: "#1042", status: "pending" }

const conversation: ThreadMessage[] = [
  {
    id: "m3",
    kind: ThreadMessageKind.note,
    body: "Revisar el pedido",
    at: Date.UTC(2026, 11, 3),
    author: { id: "u1", name: "Ana", role: ThreadAuthorRole.staff },
  },
  {
    id: "m2",
    kind: ThreadMessageKind.reply,
    body: "Lo miramos",
    at: Date.UTC(2026, 11, 2),
    author: { id: "u1", name: "Ana", role: ThreadAuthorRole.staff },
  },
  {
    id: "m1",
    kind: ThreadMessageKind.reply,
    body: "No llega mi pedido",
    at: Date.UTC(2026, 11, 1),
    author: { id: "c1", name: "Luis", role: ThreadAuthorRole.customer },
  },
]

type Source = ThreadSource<Ticket, number> & {
  list: ReturnType<typeof vi.fn<ThreadSource<Ticket, number>["list"]>>
  post: ReturnType<typeof vi.fn<ThreadSource<Ticket, number>["post"]>>
}

const freshTickets = () => memoryService(ticket, { rows: [current] })

function threadSource(over: Partial<ThreadSource<Ticket, number>> = {}, service = freshTickets()): Source {
  const messages = [...conversation]
  return {
    list: vi.fn((_id: number, query: ThreadQuery) => {
      const page = isPagePosition(query.position) ? query.position.page : 1
      const start = (page - 1) * query.size
      return Promise.resolve({ items: messages.slice(start, start + query.size), total: messages.length })
    }),
    post: vi.fn(async (id: number, input: ThreadPost, context) => {
      const message: ThreadMessage = {
        id: `m${String(messages.length + 1)}`,
        kind: input.kind,
        body: input.body,
        at: Date.UTC(2026, 11, 4),
        author: { id: "u1", name: "Ana", role: ThreadAuthorRole.staff },
      }
      messages.unshift(message)
      if (input.kind !== ThreadMessageKind.reply) return { message }
      return { message, record: await service.update(id, { status: "open" }, context) }
    }),
    ...over,
  } as Source
}

function ticketsWith(
  source: ThreadSource<Ticket, number>,
  can?: Parameters<typeof defineThread>[1]["can"],
  service = freshTickets(),
  blind = false,
) {
  const tickets = defineResource("threadTickets", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: textField(),
      status: choice(defineValues({ open: "Open", pending: "Pending", closed: "Closed" }), { required: true }),
    },
    ...(blind
      ? {
          can: {
            list: () => ({ allowed: false, reason: "solo el equipo" }),
            get: () => ({ allowed: false, reason: "solo el equipo" }),
            create: () => ({ allowed: false, reason: "solo el equipo" }),
            update: () => ({ allowed: false, reason: "solo el equipo" }),
            remove: () => ({ allowed: false, reason: "solo el equipo" }),
            export: () => ({ allowed: false, reason: "solo el equipo" }),
            import: () => ({ allowed: false, reason: "solo el equipo" }),
          },
        }
      : {}),
  })
  return defineThread(tickets, { id: "messages", source, ...(can ? { can } : {}) })
}

function Layer({ children, client }: { children: ReactNode; client?: QueryClient }) {
  return (
    <DataLayer
      client={client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/threadTickets/1")}
      locale={spanish}
    >
      {children}
    </DataLayer>
  )
}

const refOf = (component: string, label?: string) => {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceThread", () => {
  test("shows the conversation oldest first, marks notes, and reads earlier messages", async () => {
    const source = threadSource()
    render(
      <Layer>
        <ResourceThread thread={ticketsWith(source)} id={1} row={current} size={2} />
      </Layer>,
    )
    const thread = await screen.findByRole("group", { name: "Conversación de #1042" })
    await within(thread).findByText("Revisar el pedido")
    const bodies = () =>
      [...thread.querySelectorAll('[data-slot="resource-thread-body"]')].map((node) => node.textContent)
    expect(bodies()).toEqual(["Lo miramos", "Revisar el pedido"])
    expect(within(thread).getByText("Nota interna")).toBeTruthy()
    fireEvent.click(within(thread).getByRole("button", { name: "Ver mensajes anteriores" }))
    await within(thread).findByText("No llega mi pedido")
    expect(bodies()).toEqual(["No llega mi pedido", "Lo miramos", "Revisar el pedido"])
    expect(within(thread).queryByRole("button", { name: "Ver mensajes anteriores" })).toBeNull()
  })

  test("replies with Cmd/Ctrl+Enter, adds notes, and updates the record the reply changed", async () => {
    const service = freshTickets()
    const source = threadSource({}, service)
    const thread = ticketsWith(source, undefined, service)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    function Status() {
      const record = useResource(thread.resource, 1)
      return <output aria-label="Estado">{record.row?.status}</output>
    }
    render(
      <Layer client={client}>
        <Status />
        <ResourceThread thread={thread} id={1} row={current} />
      </Layer>,
    )
    await screen.findByText("Lo miramos")
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Estado" }).textContent).toBe("pending")
    })
    const field = screen.getByRole("textbox", { name: "Mensaje" })
    expect(field.getAttribute("placeholder")).toBe("Escribe una respuesta…")
    fireEvent.input(field, { target: { value: "Ya está en camino" } })
    fireEvent.keyDown(field, { key: "Enter", ctrlKey: true })
    await screen.findByText("Ya está en camino")
    expect(source.post).toHaveBeenCalledWith(1, { kind: "reply", body: "Ya está en camino" }, expect.anything())
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Estado" }).textContent).toBe("open")
    })
    expect((field as HTMLTextAreaElement).value).toBe("")
    fireEvent.click(screen.getByRole("radio", { name: "Nota" }))
    expect(field.getAttribute("placeholder")).toBe("Escribe una nota que solo ve tu equipo…")
    fireEvent.input(field, { target: { value: "Cliente avisado" } })
    fireEvent.click(screen.getByRole("button", { name: "Añadir nota" }))
    await screen.findByText("Cliente avisado")
    expect(source.post).toHaveBeenLastCalledWith(1, { kind: "note", body: "Cliente avisado" }, expect.anything())
  })

  test("shows the server's field error under the text and keeps it", async () => {
    const source = threadSource({
      post: () =>
        Promise.reject(
          new ServiceFailure(
            serviceError(ServiceErrorKind.validation, "Invalid", {
              status: 422,
              fields: [{ path: "body", message: "Demasiado corto" }],
            }),
          ),
        ),
    })
    render(
      <Layer>
        <ResourceThread thread={ticketsWith(source)} id={1} row={current} />
      </Layer>,
    )
    const field = await screen.findByRole("textbox", { name: "Mensaje" })
    fireEvent.input(field, { target: { value: "ok" } })
    fireEvent.click(screen.getByRole("button", { name: "Enviar respuesta" }))
    expect(await screen.findByText("Demasiado corto")).toBeTruthy()
    expect((field as HTMLTextAreaElement).value).toBe("ok")
    expect(field.getAttribute("aria-invalid")).toBe("true")
  })

  test("a refused session reads nothing; a kind the session can't post isn't offered", async () => {
    const source = threadSource()
    render(
      <Layer>
        <ResourceThread thread={ticketsWith(source, undefined, freshTickets(), true)} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("solo el equipo")).toBeTruthy()
    expect(source.list).not.toHaveBeenCalled()
    expect(screen.queryByRole("textbox")).toBeNull()
    cleanup()
    render(
      <Layer>
        <ResourceThread
          thread={ticketsWith(source, {
            note: () => ({ kind: DecisionKind.denied, code: RefusalKind.refused, reason: "las notas son del equipo" }),
          })}
          id={1}
          row={current}
        />
      </Layer>,
    )
    await screen.findByText("Lo miramos")
    expect(
      screen.getByRole("radio", { name: "Nota" }).hasAttribute("disabled") ||
        screen.getByRole("radio", { name: "Nota" }).getAttribute("aria-disabled") === "true",
    ).toBe(true)
  })

  test("agents reply and note, read the messages, and fail with why", async () => {
    const source = threadSource()
    render(
      <Layer>
        <ResourceThread
          thread={ticketsWith(source, {
            note: () => ({ kind: DecisionKind.denied, code: RefusalKind.refused, reason: "las notas son del equipo" }),
          })}
          id={1}
          row={current}
          size={10}
        />
      </Layer>,
    )
    await screen.findByText("Lo miramos")
    const components = agent.snapshot().filter(isOnPage)
    for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const ref = refOf("resource-thread", "Conversación de #1042")
    expect(agent.snapshot().find((entry) => entry.ref === ref)?.items?.[0]).toEqual({
      value: "m1",
      label: "Luis (Respuesta): No llega mi pedido",
    })
    const replied = await agent.act({ steps: [{ ref, action: "reply", args: ["Enviado hoy"] }] })
    expect(replied.ok, replied.error?.message).toBe(true)
    await screen.findByText("Enviado hoy")
    const empty = await agent.act({ steps: [{ ref, action: "reply", args: ["  "] }] })
    expect(empty.ok).toBe(false)
    expect(parseActionRefusal(empty.error)).toMatchObject({ action: "reply", kind: "unavailable" })
    expect(empty.error?.message).toContain("el mensaje está vacío")
    const note = await agent.act({ steps: [{ ref, action: "note", args: ["interno"] }] })
    expect(note.ok).toBe(false)
    expect(note.error?.message).toContain("las notas son del equipo")
    const more = await agent.act({ steps: [{ ref, action: "loadMore" }] })
    expect(more.ok).toBe(false)
    expect(more.error?.message).toContain("no hay mensajes anteriores")
    expect(source.post).toHaveBeenCalledTimes(1)
  })

  test("the composer alone posts into the conversation's cache", async () => {
    const source = threadSource()
    const thread = ticketsWith(source)
    render(
      <Layer>
        <ResourceThread thread={thread} id={1} row={current} composer={false} />
        <ResourceThreadComposer thread={thread} id={1} row={current} />
      </Layer>,
    )
    await screen.findByText("Lo miramos")
    expect(screen.getAllByRole("textbox")).toHaveLength(1)
    const field = screen.getByRole("textbox", { name: "Mensaje" })
    fireEvent.input(field, { target: { value: "Desde fuera" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enviar respuesta" }))
    })
    expect(await screen.findByText("Desde fuera")).toBeTruthy()
    expect(source.post).toHaveBeenCalledTimes(1)
  })

  test("renders on the server without reading", () => {
    const source = threadSource()
    const html = renderToString(
      <Layer>
        <ResourceThread thread={ticketsWith(source)} id={1} row={current} />
      </Layer>,
    )
    expect(html).toContain('data-slot="resource-thread"')
    expect(html).toContain('aria-label="Conversación de #1042"')
    expect(source.list).not.toHaveBeenCalled()
  })
})

const handle = (over: Partial<ResourceThreadHandle> = {}): ResourceThreadHandle => ({
  gate: () => undefined,
  refuseMore: () => undefined,
  loadMore: vi.fn(),
  refusePost: (_kind, text) => (text === "" ? "vacío" : undefined),
  post: vi.fn(() => Promise.resolve()),
  messages: () => [{ value: "m1", label: "Luis: hola" }],
  ...over,
})

describe("resourceThread primitive", () => {
  test("server-renders like the browser", () => {
    checkServer(resourceThread, { handle: handle() }, `<root aria-label="Conversación"></root>`)
  })

  test("refuses with the handle's reason and posts what it's given", async () => {
    const refused = handle({ gate: () => "No puedes verla." })
    const view = mount(resourceThread, { handle: refused }, `<root aria-label="Cerrada"></root>`)
    const step = await agent.act({
      steps: [{ ref: refOf("resource-thread", "Cerrada"), action: "reply", args: ["x"] }],
    })
    expect(step.ok).toBe(false)
    expect(step.error?.message).toContain("reply isn't available: No puedes verla")
    expect(refused.post).not.toHaveBeenCalled()
    view.unmount()
    const open = handle()
    const ready = mount(resourceThread, { handle: open }, `<root aria-label="Abierta"></root>`)
    const noted = await agent.act({
      steps: [{ ref: refOf("resource-thread", "Abierta"), action: "note", args: ["ok"] }],
    })
    expect(noted.ok, noted.error?.message).toBe(true)
    expect(open.post).toHaveBeenCalledWith("note", "ok")
    ready.unmount()
  })
})
