import type { Example } from "../gallery"

export const queryGrammarExamples: readonly Example[] = [
  {
    title: "orders-url.ts",
    lead: "QueryPreset.app, the default: App SDK's own grammar, here only renaming the search box's param for a URL already shared around.",
    code: `// /orders?search=acme&status=pending&sort=placedAt.desc&page=2
export const ordersUrl = defineQueryCodec<OrderFilter>({ search: "search" })

<ResourcePage resource={orders} view={{ codec: ordersUrl }} />`,
  },
  {
    title: "tickets-service.ts",
    lead: "QueryPreset.rest: a plain REST backend with pages from 1, a repeated sort param and its own names, under a URL with -field sorts.",
    code: `// /tickets?assignee=me&sort=-sla&page=2
export const ticketsUrl = defineQueryCodec<TicketFilter>({
  sort: { syntax: SortSyntax.signed, aliases: { sla: "slaDueAt" } },
})

// GET /api/tickets?assigneeId=me&sort=slaDueAt,desc&size=20&page=2 → { items, total }
export const ticketService = restService<Ticket, number, TicketFilter>("/api/tickets", {
  query: defineQueryCodec<TicketFilter>({
    preset: QueryPreset.rest,
    params: { assignee: { ...listParam({ join: "," }), name: "assigneeId" } },
  }),
})`,
  },
  {
    title: "products-service.ts",
    lead: "QueryPreset.spring: Spring Data REST with pages from 0, its own sort names and a search endpoint for the list, under a 1-based URL with a 1 flag.",
    code: `// /products?lowStock=1&sort=-price&page=3
export const productsUrl = defineQueryCodec<ProductFilter>({
  sort: { syntax: SortSyntax.signed },
  params: { lowStock: flagParam() },
})

// GET /api/products/search/filter?lowStock=true&sort=unitPrice,desc&size=20&page=2 → { content, page }
// while GET, PATCH and DELETE /api/products/7 stay where they were
export const productService = springService<Product, number, ProductFilter>("/api/products", {
  paths: { list: "/api/products/search/filter" },
  query: defineQueryCodec<ProductFilter>({
    preset: QueryPreset.spring,
    sort: { aliases: { unitPrice: "price", stockOnHand: "onHand" } },
  }),
})`,
  },
]
