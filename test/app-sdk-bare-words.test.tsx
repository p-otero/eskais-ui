import {
  appLocale,
  defineAction,
  defineLocale,
  definePermissions,
  defineResource,
  memoryRouter,
  memoryService,
  msg,
  type Locale,
} from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer, LocaleProvider, usePermissionSession } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourcePage } from "@/components/ui/resource-page"

const unworded = "⚠"

// Spec: a client component's server render has no request scope, so a text worded without the hook's locale would take
// the app's fallback there and not the provider's. This locale answers every such text with a mark the page must not show.
const bare: Locale = { code: "en", t: (key) => `${unworded}${key}`, has: () => true }

const line = z.object({ id: z.number(), sku: z.string(), open: z.boolean() })
type Line = z.infer<typeof line>

const spanish = defineLocale("es", {
  base: es,
  messages: {
    resources: { lines: { one: "Línea", other: "Líneas", fields: { sku: "Referencia", open: "Abierta" } } },
    shipping: { ship: "Enviar", refused: "Solo se envían las líneas abiertas.", confirm: "¿Enviar {count} líneas?" },
    permissions: { readOnly: "Tu rol solo puede leer." },
  },
})

const Op = { read: "read", write: "write" } as const
const permissions = definePermissions({
  operations: Op,
  uses: { list: Op.read, get: Op.read, create: Op.write, update: Op.write, remove: Op.write, "lines.ship": Op.write },
  roles: (claims: { role: string }) => claims.role,
  rules: { roles: { viewer: { read: true, write: () => ({ allowed: false, reason: msg("permissions.readOnly") }) } } },
})

const lines = defineResource<Line>()({
  key: "lines",
  schema: line,
  service: memoryService(line, {
    rows: [
      { id: 1, sku: "A-1", open: true },
      { id: 2, sku: "B-2", open: false },
    ],
  }),
  title: (row) => row.sku,
})
const ship = defineAction<Line>({
  id: "lines.ship",
  resource: lines,
  label: msg("shipping.ship"),
  can: (row) => row?.open !== false || { allowed: false, reason: msg("shipping.refused") },
  confirm: { title: msg("shipping.confirm") },
  run: () => Promise.resolve(),
})

function Viewer({ children }: { children: ReactNode }) {
  const session = usePermissionSession(permissions, { user: { name: "Ana" }, claims: { role: "viewer" } })
  return (
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/lines")}
      session={session}
    >
      {children}
    </DataLayer>
  )
}

function Screen({ children }: { children: ReactNode }) {
  return (
    <LocaleProvider locale={spanish}>
      <Viewer>{children}</Viewer>
    </LocaleProvider>
  )
}

let stop: () => void = () => {}
beforeAll(() => {
  stop = appLocale.resolveWith(() => bare)
})
afterAll(() => stop())
afterEach(cleanup)

describe("the App SDK blocks word what they render in the provider's language, never the bare app locale", () => {
  test("a list with its row actions, refusals and the session's reasons", async () => {
    render(
      <Screen>
        <ResourcePage resource={lines} />
      </Screen>,
    )
    await screen.findByRole("table", { name: "Líneas" })
    await screen.findByText("B-2")
    expect(document.body.innerHTML).not.toContain(unworded)
  })

  test("an action button refused by the session, and a create form", async () => {
    render(
      <Screen>
        <ResourceActionButton action={ship} />
        <ResourceForm resource={lines} />
      </Screen>,
    )
    expect(await screen.findByRole("button", { name: /Enviar/ })).toBeTruthy()
    await screen.findByRole("textbox", { name: "Referencia" })
    expect(document.body.innerHTML).toContain("Tu rol solo puede leer")
    expect(document.body.innerHTML).not.toContain(unworded)
  })
})
