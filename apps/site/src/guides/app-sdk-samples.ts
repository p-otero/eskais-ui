export const backends = `import { springService } from "@eskais/app-sdk"

// ?page=0&size=25&sort=name,asc&sort=id,desc; reads Page, PagedModel ({ page: { … } }) or Slice (slice: true)
const service = springService<Customer, number>("/api/customers", {
  springFilter: true, // ?filter=status in ['active'] and createdAt >: '2026-01-01'
  version: { read: VersionRead.etag, send: VersionSend.ifMatch },
})
// ProblemDetail (RFC 9457) and Bean Validation errors become ServiceErrors with field errors`

export const session = `import { betterAuthSession, betterAuthServerSession } from "@eskais/app-sdk"
import { useBetterAuthSession } from "@eskais/app-sdk/react"
import { admin, support } from "./permissions" // roles from Better Auth's access control

const options = { roles: { admin, support }, signedOut: "Sign in first." }

function App() {
  const session = useBetterAuthSession(authClient.useSession(), options)
  return <DataLayer session={session} labels={dataLabelsEn}>…</DataLayer>
}

// on the server
const session = await betterAuthServerSession(auth, request.headers, options)
session.can("customers.block") // asks the roles for { customers: ["block"] }`

export const more = `export const customers = defineResource<Customer>()({
  // …
  shortcuts: { list: "g c", create: "n" }, // navItem(customers) goes with g c; n opens New on its page
  fields: [
    { key: "segmentId", resource: () => segments, create: true }, // "Create “x”" in the combobox
    { key: "startsAt" }, // z.iso.datetime(): a date and time picker
    { key: "color", as: FieldKind.color },
  ],
})

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email" },
  mode: ImportMode.upsert,
  key: "email",
})

<ResourcePage resource={customers} importer={customerImport} />`

export const relations = `export const orders = defineResource<Order>()({
  key: "orders",
  // …
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }),
    tags: manyToMany(() => tags, { key: "tagIds" }),
    shipping: embeds(address), // a subdocument stored in the record
  },
  columns: [{ key: "number" }, { key: "customer" }, { key: "customer.country.name" }, { key: "tags" }],
})

export const customers = defineResource<Customer>()({
  // …
  relations: {
    country: belongsTo(() => countries, { key: "countryId", snapshot: ["name"] }),
    orders: hasMany("orders", { foreignKey: "customerId" }), // by key: the two point at each other
  },
})`
