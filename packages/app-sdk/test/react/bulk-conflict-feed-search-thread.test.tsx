import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode, useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { createControllerScope } from "../../src/controller/controller.ts"
import {
  data as dataField,
  defineApp,
  defineBulkAction,
  defineResource,
  memoryService,
  textField,
} from "../../src/index.ts"
import { defineSearch, defineThread, ThreadMessageKind, type ThreadSource } from "../../src/entry/features.ts"
import { DataLayer, useBulkAction, useEditConflict } from "../../src/react/index.ts"
import { resourceFeedKey } from "../../src/react/keys.ts"
import { useResourceFeed } from "../../src/react/entry/live.ts"
import { useSearch, useThread } from "../../src/react/entry/features.ts"
import { sessionScope } from "../../src/session/scope.ts"
import { backoffice } from "../fixtures.ts"

const ticketSchema = z.object({ id: z.number(), status: z.string() })
type Ticket = z.infer<typeof ticketSchema>

afterEach(() => {
  cleanup()
})

describe("useBulkAction, useEditConflict, useResourceFeed, useSearch and useThread on defineController", () => {
  test("register all 5 controllers in DataLayer.scope, survive StrictMode and clean up on unmount", async () => {
    const { customers, countries, customerService } = backoffice({ count: 6, versioned: true })
    const rows = customerService.rows().slice(0, 2)
    const bulkAction = defineBulkAction(customers, {
      id: "customers.touch-ui",
      each: () => Promise.resolve(),
    })
    const search = defineSearch({ resources: [countries], debounce: 10 })
    const ticketService = memoryService<Ticket, number>(ticketSchema, { rows: [{ id: 1, status: "open" }] })
    const tickets = defineResource("reactTickets", {
      one: "Ticket",
      other: "Tickets",
      service: ticketService,
      title: (row) => row.status,
      fields: {
        id: dataField(z.number()),
        status: textField(),
      },
    })
    const threadSource: ThreadSource<Ticket, number> = {
      list: () => Promise.resolve({ items: [{ id: "m1", kind: ThreadMessageKind.reply, body: "Hello", at: 100 }] }),
      post: (_id, input) => Promise.resolve({ message: { id: "m2", kind: input.kind, body: input.body, at: 200 } }),
    }
    const thread = defineThread(tickets, { id: "messages", source: threadSource })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1 }
    const scope = createControllerScope()

    function Combined() {
      const [query, setQuery] = useState("Espa")
      const bulk = useBulkAction(bulkAction)
      const edit = useEditConflict(customers, 1)
      const feed = useResourceFeed(customers, { size: 3 })
      const searchState = useSearch(search, query)
      const threadState = useThread(thread, 1)
      return (
        <div>
          <span data-testid="feed">{String(feed.rows.length)}</span>
          <span data-testid="search">{searchState.results?.hits[0]?.title ?? ""}</span>
          <span data-testid="thread">{String(threadState.messages.length)}</span>
          <span data-testid="bulk">{String(bulk.result?.succeeded.length ?? 0)}</span>
          <span data-testid="conflict">{String(edit.conflict !== undefined)}</span>
          <button type="button" onClick={() => void bulk.run(rows)}>
            Run bulk
          </button>
          <button type="button" onClick={() => setQuery("Francia")}>
            Switch search
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} app={defineApp()} user={user} scope={scope}>
          <Combined />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => {
      expect(screen.getByTestId("feed").textContent).toBe("3")
      expect(screen.getByTestId("search").textContent).toBe("España")
      expect(screen.getByTestId("thread").textContent).toBe("1")
    })
    expect(scope.size()).toBe(5)

    act(() => screen.getByRole("button", { name: "Run bulk" }).click())
    await waitFor(() => expect(screen.getByTestId("bulk").textContent).toBe("2"))

    act(() => screen.getByRole("button", { name: "Switch search" }).click())
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("Francia"))

    rendered.unmount()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("useResourceFeed renders prefetched pages on SSR with renderToString and leaks zero observers", () => {
    const { customers, customerService } = backoffice({ count: 4 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1 }
    const key = resourceFeedKey(customers, sessionScope({ user }), {
      filter: {},
      search: undefined,
      sort: customers.defaultSort,
      size: 2,
    })
    client.setQueryData(key, {
      pages: [{ items: customerService.rows().slice(0, 2), total: 4 }],
      pageParams: [{ page: 1 }],
    })

    function ServerFeed() {
      const feed = useResourceFeed(customers, { size: 2 })
      return (
        <div>
          <span data-testid="loading">{String(feed.isLoading)}</span>
          <span data-testid="count">{String(feed.rows.length)}</span>
        </div>
      )
    }

    const html = renderToString(
      <DataLayer client={client} app={defineApp()} user={user}>
        <ServerFeed />
      </DataLayer>,
    )

    expect(html).toContain('data-testid="loading">false<')
    expect(html).toContain('data-testid="count">2<')
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})
