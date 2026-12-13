import type { Example } from "../gallery"

export const localeExamples: readonly Example[] = [
  {
    title: "locale-en.ts",
    lead: "English for a helpdesk: the shipped catalog, and the app's own words for its resources and refusals.",
    code: `import en from "@eskais/app-sdk/locales/en.json"

export const locale = defineLocale("en", {
  base: en,
  timeZone: "Europe/London",
  messages: {
    resources: {
      tickets: {
        one: "Ticket",
        other: "Tickets",
        fields: { subject: "Subject", priority: "Priority", openedAt: "Opened" },
        values: { priority: { low: "Low", normal: "Normal", urgent: "Urgent" } },
        actions: { take: "Take", archive: "Archive" },
      },
    },
    tickets: { notYours: "Only the assignee or a lead can reply." },
  },
})`,
  },
  {
    title: "locale-es.ts",
    lead: 'Spanish with the resource\'s gender, so "Nueva factura" and "Nuevo pedido" agree.',
    code: `import es from "@eskais/app-sdk/locales/es.json"

export const locale = defineLocale("es", {
  base: es,
  timeZone: "Europe/Madrid",
  messages: {
    resources: {
      invoices: { one: "factura", other: "facturas", gender: Gender.feminine, fields: { number: "Número", dueAt: "Vence" } },
      orders: { one: "pedido", other: "pedidos" },
    },
  },
})`,
  },
  {
    title: "locale-strict.ts",
    lead: "A catalog the compiler checks: leaving out a field or an enum value of the inventory is a type error.",
    code: `export const locale = defineLocale.strict("en", {
  base: en,
  resources: [items, suppliers],
  messages: {
    resources: {
      inventory: { one: "Item", other: "Items", fields: { sku: "SKU", name: "Name", onHand: "On hand", unitCost: "Unit cost", warehouse: "Warehouse" } },
      suppliers: { one: "Supplier", other: "Suppliers", fields: { name: "Name", email: "Email" } },
    },
  },
})`,
  },
  {
    title: "switch-language.tsx",
    lead: "Switching between English and Spanish at runtime: every block rewords itself, no reload.",
    code: `const locales = { en: defineLocale("en", { base: en, messages: appEn }), es: defineLocale("es", { base: es, messages: appEs }) }

function App() {
  const [code, setCode] = useState<keyof typeof locales>("en")
  return <DataLayer locale={locales[code]} …><LanguageSwitch value={code} onChange={setCode} />…</DataLayer>
}`,
  },
]

export const formatExamples: readonly Example[] = [
  {
    title: "invoice-row.tsx",
    lead: "An invoice row: the amount in its own currency, the due date, and how long ago it was sent.",
    code: `const fmt = useFormat()
<>
  <span>{fmt.currency(invoice.total, invoice.currency)}</span>
  <time dateTime={invoice.dueAt}>{fmt.date(invoice.dueAt, DateLength.long)}</time>
  <span>{fmt.relative(invoice.sentAt)}</span>
</>`,
  },
  {
    title: "stock-tile.tsx",
    lead: "A stat tile with the stock value, the share of items below their reorder point, and the export's size.",
    code: `const fmt = useFormat({ currency: "EUR" })
fmt.currency(totalValue, undefined, { maximumFractionDigits: 0 }) // "€182,400"
fmt.percent(lowStock / items.length, 1) // "7.5%"
fmt.fileSize(exportBytes) // "3.2 MB"`,
  },
  {
    title: "server-email.ts",
    lead: "A server-side reminder email in the customer's language and zone, the same text the browser would show.",
    code: `const fmt = format(customer.locale, { timeZone: customer.timeZone, currency: "EUR" })
const body = \`\${fmt.currency(order.total)} · \${fmt.dateTime(order.placedAt)}\`
fmt.list(order.items.map((item) => item.name), ListJoin.and) // "Chair, Lamp and Table"`,
  },
]
