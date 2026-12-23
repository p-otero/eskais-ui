import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from "vitest"

import { assumeType } from "../../src/core/assume.ts"
import {
  choiceField,
  defineResource,
  defineValues,
  Hidden,
  linesField,
  Loaded,
  numberField,
  readOnlyService,
  textField,
  type AnyResource,
} from "../../src/index.ts"
import { resourceDetailKey } from "../../src/react/keys.ts"
import { DataLayer, useResource, useResourceList } from "../../src/react/index.ts"

let warn: MockInstance<typeof console.warn>
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const said = () => warn.mock.calls.map(([message]) => String(message))

const state = defineValues({ open: "Open", closed: "Closed" })
const fields = {
  id: numberField(),
  number: textField({ label: "Number" }),
  note: textField({ label: "Note", nullable: true }),
  state: choiceField(state, { label: "State" }),
  margin: numberField({
    label: "Margin",
    can: ({ has }: { has: (permission: string) => boolean }) => has("margin") || Hidden,
  }),
  history: textField({ label: "History", loaded: Loaded.detail }),
  lines: linesField({ quantity: numberField({ label: "Quantity" }) }, { label: "Lines" }),
}
const good = { id: 1, number: "A-1", note: null, state: "open", margin: 3, lines: [{ quantity: 1 }] }

function backendOf(key: string, rows: readonly object[]): AnyResource {
  const answer = assumeType<never[]>(rows)
  return defineResource(key, {
    service: readOnlyService({
      list: () => Promise.resolve({ items: answer, total: rows.length }),
      get: () => Promise.resolve(answer[0]!),
    }),
    title: ({ id }) => String(id),
    fields,
  })
}

function List({ resource }: { resource: AnyResource }) {
  return <p>{useResourceList(resource).rows.length} rows</p>
}
function Record({ resource }: { resource: AnyResource }) {
  return <p>{useResource(resource, 1).row === undefined ? "waiting" : "here"}</p>
}
function layer(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<DataLayer client={client}>{children}</DataLayer>)
  return client
}

test("a list whose rows don't fit says each field once, with what came and never its value", async () => {
  const rows = [
    good,
    { ...good, id: 2, number: null, state: "archived", margin: undefined, lines: [{ quantity: "two" }] },
    { ...good, id: 3, number: undefined, lines: [{ quantity: 1 }, { quantity: "three" }] },
  ]
  const resource = backendOf("misfit-list", rows)
  layer(<List resource={resource} />)
  await screen.findByText("3 rows")
  await waitFor(() => expect(warn).toHaveBeenCalledTimes(3))
  expect(said().map((message) => message.split(",")[0])).toEqual([
    "misfit-list.number: the backend sent `null`",
    "misfit-list.state: the backend sent a string",
    "misfit-list.lines.quantity: the backend sent a string",
  ])
  expect(said()[0]).toContain("`nullable: true` if it may be empty")
  expect(said().join(" ")).not.toMatch(/archived|two|three/u)

  await resource.source.fetchPage(
    { filter: {}, sort: [], size: 10, position: { page: 1 } },
    { signal: new AbortController().signal },
  )
  await new Promise((done) => setTimeout(done))
  expect(warn).toHaveBeenCalledTimes(3)
})

test("rows that fit say nothing; a record the backend sends does, and not one the app writes in the cache", async () => {
  const fits = backendOf("fits", [good])
  layer(<List resource={fits} />)
  await screen.findByText("1 rows")
  const misfit = backendOf("misfit-record", [{ ...good, history: 7 }])
  const client = layer(<Record resource={misfit} />)
  await screen.findByText("here")
  await waitFor(() => expect(warn).toHaveBeenCalledTimes(1))
  expect(said()[0]).toMatch(/^misfit-record\.history: the backend sent a number/u)

  client.setQueryData(resourceDetailKey(misfit, "1"), { ...good, number: 5 })
  await new Promise((done) => setTimeout(done, 20))
  expect(warn).toHaveBeenCalledTimes(1)
})

test("a production build checks nothing", async () => {
  vi.stubEnv("NODE_ENV", "production")
  const resource = backendOf("in-production", [{ ...good, number: 5 }])
  layer(
    <>
      <List resource={resource} />
      <Record resource={resource} />
    </>,
  )
  await screen.findByText("1 rows")
  await screen.findByText("here")
  await new Promise((done) => setTimeout(done, 20))
  expect(warn).not.toHaveBeenCalled()
})
