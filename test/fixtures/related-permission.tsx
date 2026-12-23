import {
  defineApp,
  defineLocale,
  defineResource,
  Hidden,
  memoryRouter,
  memoryService,
  type AnyResource,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { getConfig } from "@testing-library/react"
import type { ReactNode } from "react"
import { z } from "zod"

import { data, relation, text } from "@/components/ui/fields"

/** Whether the order's row brings its customer, or names it and App SDK reads it. */
export const Brings = { record: "record", id: "id" } as const
export type Brings = (typeof Brings)[keyof typeof Brings]

export const clerk = { id: "eva", name: "Eva", permissions: [] }
export const manager = { id: "ana", name: "Ana", permissions: ["customers.contact"] }
export type Person = typeof clerk | typeof manager

const contact = ({ has }: { has: (permission: string) => boolean }) => has("customers.contact") || Hidden

const country = { id: 34, code: "ES", name: "secret country" }
const customer = { id: 7, name: "Lince", email: "secret@lince.example", country }

/** Orders with two columns of their customer's, whose permission only the customer's and the country's fields say. */
export function relatedShop(brings: Brings, countryShows: "code" | "name" = "code"): AnyResource {
  const countries = defineResource(`permission-countries-${brings}-${countryShows}`, {
    one: "Country",
    other: "Countries",
    service: memoryService(z.object({ id: z.number(), code: z.string(), name: z.string() }), { rows: [country] }),
    title: (row) => row.code,
    fields: {
      id: data(z.number()),
      code: text({ label: "Code" }),
      name: text({ label: "Name", sortable: true, can: contact }),
    },
  })
  const customers = defineResource(`permission-customers-${brings}-${countryShows}`, {
    one: "Customer",
    other: "Customers",
    service: memoryService(
      z.object({
        id: z.number(),
        name: z.string(),
        email: z.string(),
        country: z.object({ id: z.number(), code: z.string(), name: z.string() }),
      }),
      { rows: [customer] },
    ),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", sortable: true }),
      email: text({ label: "Email", sortable: true, can: contact }),
      country: relation(() => countries, { label: "Country", show: countryShows, input: "countryId" }),
    },
  })
  const columns = ["email", "country.name"] as const
  const shared = { one: "Order", other: "Orders" }
  if (brings === Brings.record) {
    const service = memoryService(
      z.object({
        id: z.number(),
        number: z.string(),
        customer: z.object({
          id: z.number(),
          name: z.string(),
          email: z.string(),
          country: z.object({ id: z.number(), code: z.string(), name: z.string() }),
        }),
      }),
      { rows: [{ id: 1, number: "PO-1", customer }] },
    )
    return defineResource("permission-orders", {
      ...shared,
      service: { ...service, capabilities: { ...service.capabilities, relationSort: true } },
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Number" }),
        customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", columns }),
      },
    })
  }
  const service = memoryService(z.object({ id: z.number(), number: z.string(), customerId: z.number() }), {
    rows: [{ id: 1, number: "PO-1", customerId: 7 }],
  })
  return defineResource("permission-orders", {
    ...shared,
    service: { ...service, capabilities: { ...service.capabilities, relationSort: true } },
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number" }),
      customerId: relation(() => customers, { label: "Customer", show: "name", load: true, columns }),
    },
  })
}

const region = { id: 88, code: "GAL", name: "secret region" }
const client = { id: 7041, code: "CUS-1", name: "secret client", region }

type NamedOptions = { canOpen?: boolean; canContact?: typeof contact }

/** Invoices whose client, and its region, are shown by a `name` only `customers.contact` sees. */
export function namedShop(brings: Brings, { canOpen = true, canContact = contact }: NamedOptions = {}) {
  const regions = defineResource(`named-regions-${brings}`, {
    one: "Region",
    other: "Regions",
    service: memoryService(z.object({ id: z.number(), code: z.string(), name: z.string() }), { rows: [region] }),
    title: (row) => row.code,
    fields: { id: data(z.number()), code: text(), name: text({ sortable: true, can: canContact }) },
  })
  const regionRow = z.object({ id: z.number(), code: z.string(), name: z.string() })
  const clientRow = z.object({ id: z.number(), code: z.string(), name: z.string(), region: regionRow })
  const clients = defineResource(`named-clients-${brings}`, {
    one: "Client",
    other: "Clients",
    service: memoryService(clientRow, { rows: [client] }),
    title: (row) => row.code,
    description: (row) => `About ${row.code}`,
    can: { get: canOpen || Hidden },
    fields: {
      id: data(z.number()),
      code: text(),
      name: text({ sortable: true, can: canContact }),
      region: relation(() => regions, { label: "Region", show: "name", input: "regionId" }),
    },
  })
  const shared = { one: "Invoice", other: "Invoices" }
  const says = { label: "Client", show: "name", sortable: true, filter: true } as const
  if (brings === Brings.record) {
    const service = memoryService(z.object({ id: z.number(), number: z.string(), client: clientRow }), {
      rows: [{ id: 1, number: "INV-1", client }],
    })
    const invoices: AnyResource = defineResource("named-invoices", {
      ...shared,
      service: { ...service, capabilities: { ...service.capabilities, relationSort: true } },
      title: (row) => row.number,
      fields: {
        id: data(z.number()),
        number: text({ label: "Number", sortable: true }),
        client: relation(() => clients, { ...says, input: "clientId" }),
      },
    })
    return invoices
  }
  const service = memoryService(z.object({ id: z.number(), number: z.string(), clientId: z.number() }), {
    rows: [{ id: 1, number: "INV-1", clientId: 7041 }],
  })
  const invoices: AnyResource = defineResource("named-invoices", {
    ...shared,
    service: { ...service, capabilities: { ...service.capabilities, relationSort: true } },
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number", sortable: true }),
      clientId: relation(() => clients, { ...says, load: true }),
    },
  })
  return invoices
}

const english = defineLocale("en", { base: en })

export const permissionClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

/** Resolves once the block's reads have answered: a busy machine makes it later, never a failure of its own. */
export function readsAnswered(queryClient: QueryClient): Promise<void> {
  const cache = queryClient.getQueryCache()
  const isRead = () => queryClient.isFetching() === 0 && cache.getAll().some(({ state }) => state.data !== undefined)
  return getConfig().asyncWrapper(
    () =>
      new Promise<void>((resolve) => {
        const stop = cache.subscribe(check)
        function check() {
          if (!isRead()) return
          stop()
          resolve()
        }
        check()
      }),
  )
}

type PermissionLayerProps = { person: Person; children: ReactNode; queryClient?: QueryClient }

export function PermissionLayer({ person, children, queryClient = permissionClient() }: PermissionLayerProps) {
  return (
    <DataLayer
      client={queryClient}
      router={memoryRouter("/permission-orders")}
      app={defineApp({ locales: [english] })}
      user={person}
    >
      {children}
    </DataLayer>
  )
}
