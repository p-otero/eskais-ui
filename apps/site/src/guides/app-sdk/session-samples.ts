export const idleTimeout = `import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"
import { useIdleHold } from "@eskais/app-sdk/auth/react"

// Once, under the DataLayer: activity in any tab counts in all of them, and one tab running out
// signs every tab out. onIdle runs after the onSessionEnd listeners (drafts flushing) settle.
<NavIdleTimeout after={15 * 60_000} warnFor={60_000} onIdle={() => authClient.signOut()} />

// Nothing times out while an upload, an export or an import is under way
function UploadButton({ file }: { file: File }) {
  const [uploading, setUploading] = useState(false)
  useIdleHold("upload", { enabled: uploading })
  …
}

// Or from code outside React: a release per hold
const release = sessionHolds.hold("export")
try {
  await exportOrders()
} finally {
  release()
}`

export const sessionEnd = `import { endSession, onSessionEnd, SessionEndReason } from "@eskais/app-sdk"

// Anything that must happen before the session goes: a draft written, a cache cleared
onSessionEnd((ending) => {
  ending.waitUntil(saveDraftNow())
})

// Your own Sign out button ends the session the same way, then signs out
await endSession(SessionEndReason.logout)
await authClient.signOut()`

export const settingsCode = `import { defineValues, TextFormat } from "@eskais/app-sdk"
import { cookiePreferences, defineSettings, settingsItem } from "@eskais/app-sdk/settings"
import { choice, number, text } from "@/components/ui/fields"

export const density = defineValues({ comfortable: "Comfortable", compact: "Compact" })

export const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density" }),
    pageSize: number({ label: "Rows per page", integer: true, min: 10, max: 100 }),
    notificationEmail: text({ label: "Email for notices", format: TextFormat.email }),
  },
  defaults: { density: density.values.comfortable, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences(), // or localPreferences(), servicePreferences(service), the DataLayer's own
})

// In the nav manifest, and the screen on its page
settingsItem(preferences, { to: "/settings" })
<NavSettings settings={preferences} />

// Anywhere below the DataLayer
const { values, set } = useSettings(preferences)
await set({ density: density.values.compact }) // shows at once, rolls back with the error if the store fails`

export const settingsNext = `// app/(admin)/layout.tsx: a server component reads the cookie, so the first render is right
import { readSettings } from "@eskais/app-sdk/next/server"

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const settings = await readSettings(preferences)
  const { density } = preferences.read(settings[preferences.key])
  return (
    <div data-density={density}>
      <SettingsHydration values={settings}>
        <AdminProviders>{children}</AdminProviders>
      </SettingsHydration>
    </div>
  )
}`

export const shortcutsCode = `import { defineNav, defineShortcuts, navItem } from "@eskais/app-sdk"

export const nav = defineNav({
  items: [navItem(orders, { shortcut: "g o" })], // each page's shortcut joins the manifest
  shortcuts: defineShortcuts([
    {
      id: "orders.new",
      keys: "n", // "mod+k" is ⌘K on a Mac and Ctrl+K elsewhere; "g o" is a sequence
      label: "New order",
      group: "Orders",
      can: () => (exporting ? { allowed: false, reason: "An export is running." } : true),
      run: ({ router }) => router?.navigate(orders.paths.create()),
    },
  ]),
})

// NavShell (or NavCommand) registers them: never while typing in a field, listed in
// ShortcutsDialog under their group, and in the ⌘K palette as commands.
// Without either: const detach = nav.shortcuts().attach({ router })`

export const urlStateCode = `import { defineUrlState } from "@eskais/app-sdk"
import { useUrlState } from "@eskais/app-sdk/react"
import { z } from "zod"

export const Period = { week: "week", month: "month", quarter: "quarter" } as const

// Every field optional or with a default: a param the schema rejects falls back to it
export const dashboardFilter = z.object({
  period: z.enum(Period).default(Period.month),
  status: z.array(z.enum(orderStatus.values)).default([]),
})

function Filters() {
  const [filter, setFilter] = useUrlState(dashboardFilter) // ?period=week&status=paid
  return <SegmentedControl value={filter.period} onValueChange={(period) => setFilter({ period })} … />
}

// A server component reads the same params from the page's searchParams
export default async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const filter = defineUrlState(dashboardFilter).parse(await searchParams)
  …
}`

export const formatCode = `import { defineLocale, format } from "@eskais/app-sdk"
import { useFormat } from "@eskais/app-sdk/react"

const locale = defineLocale("es", { base: es, timeZone: "Europe/Madrid" }) // or fromNextIntl(t, { locale, timeZone })

function OrderSummary({ order }: { order: Order }) {
  const fmt = useFormat() // the DataLayer's language and zone
  return (
    <p>
      {fmt.currency(order.total)} · {fmt.relative(order.placedAt)} · {fmt.fileSize(order.attachmentBytes)}
    </p>
  )
}

// Outside React: the same output on the server and in the browser
format(locale).dateTime(order.placedAt) // "4 dic 2026, 0:30"
format("en").list(["Ana", "Luis", "Eva"]) // "Ana, Luis, and Eva"`
