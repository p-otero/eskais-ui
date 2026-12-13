export const queryGrammarCode = `import { defineQueryCodec, QueryPreset, SortSyntax } from "@eskais/app-sdk"

// What the address bar shows: /products?q=mesa&sort=-price&page=2
export const productsUrl = defineQueryCodec<ProductFilter>({ sort: { syntax: SortSyntax.signed } })

// What the service sends: ?q=mesa&sort=unitPrice,desc&size=25&page=1
export const productsBackend = defineQueryCodec<ProductFilter>({
  preset: QueryPreset.spring,
  sort: { aliases: { unitPrice: "price" } },
})

export const products = defineResource<Product>()({
  key: "products",
  service: restService<Product, number>("/api/products", { query: productsBackend }),
  …
})

<ResourcePage resource={products} view={{ codec: productsUrl }} />

// app/(admin)/[[...path]]/page.tsx: the server render reads the same page
navPage(nav, { view: (resource) => (resource.key === "products" ? { codec: productsUrl } : undefined), … })

// app/api/products/[[...id]]/route.ts: the route reads what the service sends
export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(products, { query: productsBackend })`

export const urlStateParamsCode = `// /calendar?date=2027-03-20&kind=room&past=1
const calendar = z.object({
  date: z.iso.date().default(today),
  kind: z.enum(ResourceKind).optional(),
  past: z.boolean().default(false),
})
const calendarParams = { past: flagParam() }

const [state, setState] = useUrlState(calendar, { params: calendarParams })`

export const tableGrammarCode = `<ServerDataTable
  label="Tickets"
  source={tickets}
  columns={columns}
  filters={ticketFilters}
  // the same grammar object App SDK takes, for the registry's own URL codec
  urlState={{ adapter: historyUrlState(), grammar: { sort: { syntax: "signed", aliases: { sla: "slaDueAt" } } } }}
  labels={labels}
/>`
