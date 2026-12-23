import type { Example } from "../gallery"

export const localeExamples: readonly Example[] = [
  {
    title: "es/tickets.ts",
    lead: "A helpdesk's tickets in Spanish: the resource, its values, its actions and a page's own sentences, checked by the compiler.",
    code: `export default [
  translate(tickets, "es", {
    one: "Ticket",
    other: "Tickets",
    fields: { subject: "Asunto", priority: "Prioridad", openedAt: "Abierto" },
  }),
  translate(priority, "es", { low: "Baja", normal: "Normal", urgent: "Urgente" }),
  translate(takeTicket, "es", { label: "Asignármelo" }),
  translate(words, "es", { notYours: "Solo responde quien lo tiene asignado o un responsable." }),
]`,
  },
  {
    title: "locale-es.ts",
    lead: 'The Spanish locale: my words, each file loaded with its language, and the gender that makes "Nueva factura" agree.',
    code: `import es from "@eskais/app-sdk/locales/es.json"

export const spanish = defineLocale("es", {
  base: es,
  timeZone: "Europe/Madrid",
  words: {
    tickets: () => import("./es/tickets"),
    invoices: () => import("./es/invoices"),
  },
  messages: { resources: { invoices: { gender: Gender.feminine } } },
})`,
  },
  {
    title: "switch-language.tsx",
    lead: "Switching between English and Spanish at runtime: every block rewords itself, no reload.",
    code: `const locales = { en: defineLocale("en", { base: en }), es: spanish }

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
fmt.currency(totalValue, { maximumFractionDigits: 0 }) // "€182,400"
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
