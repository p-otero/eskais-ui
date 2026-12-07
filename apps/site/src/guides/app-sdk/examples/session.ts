import type { Example } from "../gallery"

export const idleExamples: readonly Example[] = [
  {
    title: "finance-timeout.tsx",
    lead: "A finance back office signs out after ten minutes, with a one-minute warning, in every tab at once.",
    code: `<NavIdleTimeout
  after={10 * 60_000}
  warnFor={60_000}
  onIdle={async () => {
    await authClient.signOut()
    router.replace("/signed-out")
  }}
/>`,
  },
  {
    title: "own-warning.tsx",
    lead: "A warning of your own design: a banner with the seconds left and a Stay button.",
    code: `const idle = useIdleTimeout({ after: 15 * 60_000, warnFor: 90_000, onIdle: signOut })
if (idle.status !== IdleStatus.warning) return null
return (
  <Alert tone={Tone.warning}>
    {t("signingOut", { seconds: idle.secondsLeft })}
    <Button onClick={() => idle.stay()}>{t("stay")}</Button>
  </Alert>
)`,
  },
  {
    title: "kiosk.ts",
    lead: "A shared warehouse terminal outside React: back to the sign-in screen after two quiet minutes.",
    code: `const timeout = createIdleTimeout({ after: 2 * 60_000, crossTab: false, onIdle: () => location.assign("/badge") })
const detach = timeout.attach({ target: document }) // listens for activity; call detach() to stop
const release = timeout.hold("printing") // nothing times out while a label prints
release()`,
  },
]

export const settingsExamples: readonly Example[] = [
  {
    title: "notifications.ts",
    lead: "Each person's notification preferences, stored by your API so they follow them to any device.",
    code: `export const Digest = { never: "never", daily: "daily", weekly: "weekly" } as const

export const notifications = defineSettings({
  key: "notifications",
  schema: z.object({
    assignedToMe: z.boolean(),
    mentions: z.boolean(),
    digest: z.enum(Digest),
  }),
  defaults: { assignedToMe: true, mentions: true, digest: Digest.daily },
  storage: remotePreferences({ get: (key) => api.getPreference(key), set: (key, value) => api.setPreference(key, value) }),
})`,
  },
  {
    title: "company-settings.ts",
    lead: "Company-wide invoicing settings only admins change; everyone else sees them read-only.",
    code: `export const invoicing = defineSettings({
  key: "invoicing",
  scope: SettingsScope.app, // asks the session's can("settings.update") before a write
  schema: z.object({ prefix: z.string().max(6), dueDays: z.number().int().min(0).max(120), footer: z.string() }),
  defaults: { prefix: "INV-", dueDays: 30, footer: "" },
  storage: servicePreferences(restService("/api/company-settings")),
})

<NavSettings settings={invoicing} /> // fields from the schema, off with the reason for a viewer`,
  },
  {
    title: "table-density.tsx",
    lead: "A density switch in the header that writes at once and rolls back if the store fails.",
    code: `const { values, set, error } = useSettings(preferences)
<SegmentedControl value={values.density} onValueChange={(density) => density && void set({ density })} … />
{error ? <p role="alert">{errorText(error)}</p> : null}`,
  },
]

export const urlStateExamples: readonly Example[] = [
  {
    title: "report-range.tsx",
    lead: "A sales report's period and comparison in the URL, so a shared link opens the same report.",
    code: `const reportState = z.object({
  period: z.enum(Period).default(Period.month),
  compare: z.boolean().default(false),
})

const [state, setState] = useUrlState(reportState) // ?period=quarter&compare=true`,
  },
  {
    title: "ticket-tabs.tsx",
    lead: "The tab of a ticket's side panel, prefixed so it doesn't collide with the list's own params.",
    code: `const [panel, setPanel] = useUrlState(z.object({ tab: z.enum(PanelTab).default(PanelTab.details) }), { key: "panel" })
// ?status=open&panel.tab=history; a back press returns to the previous tab with push: true`,
  },
  {
    title: "server-read.ts",
    lead: "A server component reads the same state to fetch the right data before the page reaches the browser.",
    code: `const inventoryFilter = defineUrlState(z.object({ warehouse: z.string().optional(), low: z.boolean().default(false) }))

export default async function StockPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { warehouse, low } = inventoryFilter.parse(await searchParams)
  …
}

inventoryFilter.write({ warehouse: "lyon", low: true }) // "?warehouse=lyon&low=true", for a link`,
  },
]
