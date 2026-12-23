import { readFileSync } from "node:fs"
import { expect, test } from "vitest"

import { eskaisLinter } from "./helpers/eskais-lint"

const { lint } = eskaisLinter("eskais-data-through-resource-rule-")
const rules = { "eskais/data-through-resource": "error" }
const withAppSdk = {
  "package.json": JSON.stringify({
    dependencies: { "@eskais/app-sdk": "0.10.0", next: "16.4.6" },
  }),
}
const withSkill = {
  "package.json": JSON.stringify({ dependencies: { next: "16.4.6" } }),
  ".agents/skills/eskais-app-sdk/SKILL.md": "---\nname: eskais-app-sdk\n---\n",
}
const without = {
  "package.json": JSON.stringify({ dependencies: { next: "16.4.6" } }),
}

const flagged = (source: string, file = "src/fixture.tsx", beside: Record<string, string> = withAppSdk) => {
  const diagnostics = lint(rules, source, file, beside)
  return () =>
    diagnostics().map(({ line, message }) => [
      line,
      message.startsWith("fetch(")
        ? "fetch"
        : message.startsWith("A QueryClient")
          ? "query-client"
          : message.startsWith("Records loaded")
            ? "effect"
            : message.startsWith("A server component")
              ? "service-list"
              : message,
    ])
}

const serverPage = `import { cookies } from "next/headers"
const backend = process.env.BACKEND_URL ?? "http://localhost:4010"
export default async function Page() {
  const cookie = (await cookies()).toString()
  const session = await fetch(\`\${backend}/api/session\`, { headers: { cookie } })
  const projects = await fetch(\`\${backend}/api/projects?page=1\`, { headers: { cookie }, cache: "no-store" })
  return <pre>{JSON.stringify([await session.json(), await projects.json()])}</pre>
}
`
const flagsServerFetch = flagged(serverPage, "src/app/signed-in/catch-all/page.tsx")
test("flags a server component's fetch of the backend's /api, behind a base URL", () => {
  expect(flagsServerFetch()).toEqual([
    [5, "fetch"],
    [6, "fetch"],
  ])
})

const clientList = `"use client"
import { useEffect, useState } from "react"
export function Members() {
  const [members, setMembers] = useState([])
  const [error, setError] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/members", { signal: controller.signal })
      .then((response) => response.json())
      .then(setMembers, setError)
    return () => controller.abort()
  }, [])
  return <ul data-error={String(error)}>{members.length}</ul>
}
`
const flagsClientList = flagged(clientList, "src/components/members.tsx")
test("flags the useEffect + fetch + useState load, and its fetch to /api", () => {
  expect(flagsClientList()).toEqual([
    [6, "effect"],
    [8, "fetch"],
  ])
})

const thirdPartyEffect = `import { useEffect, useState } from "react"
export function useWeather(city) {
  const [weather, setWeather] = useState()
  useEffect(() => {
    void fetch(\`https://weather.example/v1/\${city}\`).then((response) => response.json()).then((body) => setWeather(body))
  }, [city])
  return weather
}
`
const flagsThirdPartyEffect = flagged(thirdPartyEffect, "src/hooks/use-weather.ts")
test("flags the load shape whatever the URL, since it is a hand data layer either way", () => {
  expect(flagsThirdPartyEffect()).toEqual([[4, "effect"]])
})

const urlConstant = `const url = "/api/tickets?status=open"
export async function load() {
  const response = await fetch(url)
  return response.json()
}
`
const flagsUrlConstant = flagged(urlConstant, "src/admin/tickets.ts")
test("follows a constant that holds the /api path", () => {
  expect(flagsUrlConstant()).toEqual([[3, "fetch"]])
})

const queryClient = `"use client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
const client = new QueryClient()
export function Providers({ children }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
`
const flagsQueryClient = flagged(queryClient, "src/app/products/product-list.tsx")
test("flags a QueryClient of the app's own", () => {
  expect(flagsQueryClient()).toEqual([[3, "query-client"]])
})

const dataClient = `import { QueryClient } from "@tanstack/react-query"
export function createDataClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}
export const createOther = () => 1
`
const allowsDataClient = flagged(dataClient, "src/components/ui/server-data.tsx")
test("allows the QueryClient createDataClient builds", () => {
  expect(allowsDataClient()).toEqual([])
})

const routeHandler = `export async function GET(request) {
  return fetch(\`\${process.env.BACKEND_URL}/api/projects\`, { headers: request.headers })
}
`
const allowsRouteHandler = flagged(routeHandler, "src/app/api/projects/route.ts")
test("allows a route handler that forwards to the backend", () => {
  expect(allowsRouteHandler()).toEqual([])
})

const service = `import { data, defineResource, readOnlyService, textField } from "@eskais/app-sdk"
import { z } from "zod"
export const reports = defineResource("reports", {
  one: "Report",
  other: "Reports",
  service: readOnlyService({ list: async () => (await fetch("/api/reports")).json() }),
  title: (row) => row.name,
  fields: { id: data(z.string()), name: textField() },
})
`
const allowsService = flagged(service, "src/admin/reports.ts")
test("allows a service written in a file of App SDK definitions", () => {
  expect(allowsService()).toEqual([])
})

const sdkPage = `import { createBackend } from "@eskais/app-sdk/next/server"
export default async function Page() {
  const rows = await fetch("/api/orders")
  return <pre>{String(rows.status)}</pre>
}
`
const flagsNextEntry = flagged(sdkPage, "src/app/orders/page.tsx")
test("still flags a page that only imports App SDK's Next.js helpers", () => {
  expect(flagsNextEntry()).toEqual([[3, "fetch"]])
})

const listPage = `import { SortDirection } from "@eskais/app-sdk"
import { productService } from "@/admin/products"
export default async function ProductsPage({ searchParams }) {
  const params = await searchParams
  const service = productService(process.env.BACKEND_URL)
  let result
  try {
    result = await service.list({ filter: {}, sort: [], size: 20, position: { page: Number(params.page ?? 1) } }, { signal: new AbortController().signal })
  } catch {
    return <p>Unable to load products.</p>
  }
  return <table><tbody>{result.items.map((product) => <tr key={product.id}><td>{product.name}</td></tr>)}</tbody></table>
}
`
const flagsListPage = flagged(listPage, "src/app/products/page.tsx")
test("flags a server page that calls a service's list and draws its own table", () => {
  expect(flagsListPage()).toEqual([[8, "service-list"]])
})

const otherLists = [
  flagged(
    `"use client"
export const isFree = async (email) => {
  const found = await customers.service.list({ filter: { email }, sort: [], size: 1, position: { page: 1 } }, { signal })
  return found.items.length === 0 ? null : <p>Taken</p>
}
`,
    "src/admin/new-customer.tsx",
  ),
  flagged(
    `export async function GET(request) {
  return Response.json(await orders.list({ filter: {}, sort: [], size: 50, position: { page: 1 } }, { signal: request.signal }))
}
`,
    "src/app/api/orders/route.ts",
  ),
  flagged(
    `export default async function Page() {
  const invoices = await billing.invoices.list({ limit: 3 })
  return <p>{invoices.data.length}</p>
}
`,
    "src/app/billing/page.tsx",
  ),
] as const
test("leaves a client check, a route handler and another library's list alone", () => {
  for (const diagnostics of otherLists) expect(diagnostics()).toEqual([])
})

const escapeHatch = `export async function signInWithProvider() {
  // oxlint-disable-next-line eskais/data-through-resource -- the identity provider's token exchange, not records
  return fetch("/api/oauth/token", { method: "POST" })
}
`
const acceptsDisableComment = flagged(escapeHatch, "src/auth.ts")
test("accepts a disable comment with a reason for a call that isn't records", () => {
  expect(acceptsDisableComment()).toEqual([])
})

const detectsSkill = flagged(clientList, "src/components/members.tsx", withSkill)
test("runs in a project that has the eskais-app-sdk skill installed", () => {
  expect(detectsSkill()).toEqual([
    [6, "effect"],
    [8, "fetch"],
  ])
})

const skipsWithout = [
  flagged(clientList, "src/components/members.tsx", without),
  flagged(queryClient, "src/providers.tsx", without),
  flagged(serverPage, "src/app/page.tsx", without),
] as const
test("does nothing in a project without App SDK", () => {
  for (const diagnostics of skipsWithout) expect(diagnostics()).toEqual([])
})

const forcedOn = lint({ "eskais/data-through-resource": ["error", { appSdk: true }] }, urlConstant, "src/x.ts", without)
test("the appSdk option turns it on where detection can't see App SDK", () => {
  expect(forcedOn().map(({ line }) => line)).toEqual([3])
})

const messages = lint(rules, urlConstant, "src/admin/tickets.ts", withAppSdk)
test("names the resource to declare from the path, and the escape hatch", () => {
  const [message] = messages().map((diagnostic) => diagnostic.message)
  expect(message).toContain('key: "tickets"')
  expect(message).toContain('restService("/api/tickets")')
  expect(message).toContain("oxlint-disable-next-line eskais/data-through-resource -- <why>")
})

test("ships as an error in the consumers' lint-rules config, joined to the item, and the repo enables it", () => {
  const consumer = JSON.parse(readFileSync("registry/rules/eskais-ui.oxlintrc.json", "utf8")) as {
    rules: Record<string, unknown>
  }
  expect(consumer.rules["eskais/data-through-resource"]).toBe("error")
  const registry = JSON.parse(readFileSync("registry.json", "utf8")) as {
    items: { name: string; files: { path: string; target?: string }[] }[]
  }
  const item = registry.items.find((entry) => entry.name === "lint-rules")
  expect(item?.files).toContainEqual({
    path: "registry/rules/eskais-data-through-resource.js",
    type: "registry:file",
    target: "~/eskais-data-through-resource.js",
  })
  const repo = JSON.parse(readFileSync(".oxlintrc.json", "utf8")) as {
    overrides: { files: string[]; rules: Record<string, unknown> }[]
  }
  expect(
    repo.overrides.find((override) => "eskais/data-through-resource" in override.rules)?.rules[
      "eskais/data-through-resource"
    ],
  ).toBe("error")
})
