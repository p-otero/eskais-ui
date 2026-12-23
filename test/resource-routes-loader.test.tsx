import { defineApp, defineResource, restService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, expect, test } from "vitest"

import { resourceRoute } from "@/components/ui/resource-routes"
import { data, text } from "@/components/ui/fields"
import { z } from "zod"

afterEach(cleanup)

type Item = { id: number; name: string }

function items() {
  const requests: string[] = []
  const fetch = (url: RequestInfo | URL, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("authorization")
    requests.push(`${String(url)} auth=${auth ?? "-"}`)
    return Promise.resolve(
      auth === null ? new Response(null, { status: 401 }) : Response.json({ id: 7, name: "Seven" }),
    )
  }
  const resource = defineResource("items", {
    one: "Item",
    other: "Items",
    service: restService<Item, number>("http://x/api/items", { fetch }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text(),
    },
  })
  return { resource, requests, app: defineApp({ resources: [resource], token: () => Promise.resolve("APP") }) }
}

function load(resource: ReturnType<typeof items>["resource"], client: QueryClient) {
  const { loader } = resourceRoute.detail(resource, { client })
  if (!loader) throw new Error("A route given a client preloads its record.")
  return loader({ params: { id: "7" } })
}

test("a detail route's loader reads as the DataLayer's session, under its scope", async () => {
  const { resource, requests, app } = items()
  const client = new QueryClient()
  render(
    <DataLayer client={client} app={app} user={{ id: 3 }}>
      <span />
    </DataLayer>,
  )
  await waitFor(async () => {
    expect(await load(resource, client)).toEqual({ id: 7, name: "Seven" })
  })
  expect(requests).toEqual(["http://x/api/items/7 auth=Bearer APP"])
  const keys = client
    .getQueryCache()
    .getAll()
    .map((query) => JSON.stringify(query.queryKey))
    .filter((key) => key.includes('"detail"'))
  expect(keys).toEqual([expect.stringContaining('"items","detail","7"')])
  expect(keys[0]).not.toContain("[null,null]")
})

test("before a DataLayer reads with the client, the loader leaves the record to the screen", async () => {
  const { resource, requests } = items()
  const client = new QueryClient()
  expect(await load(resource, client)).toBeUndefined()
  expect(requests).toEqual([])
})
