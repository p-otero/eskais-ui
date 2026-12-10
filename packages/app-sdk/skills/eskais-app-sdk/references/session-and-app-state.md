# Session and app state

## Who is signed in

A `Session` only reads. With an auth library (Better Auth, Firebase Auth), signing in, signing out and refreshing tokens stay with it. When your backend owns the session behind a cookie, `backendSession` signs in and out for you: see "A backend that owns the session" below and the end-to-end recipe in `references/nextjs.md`. See `references/permissions-and-nav.md` for `can` and the adapters.

```tsx
// admin/firebase-providers.tsx
"use client"

import { createSession } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useMemo, type ReactNode } from "react"

import { locale } from "./locale"
import { permissions, type Role } from "./permissions"

type FirebaseUserLike = { uid: string; displayName: string | null; getIdToken(): Promise<string> }

export function FirebaseProviders({
  user,
  role,
  children,
}: {
  user: FirebaseUserLike | null
  role: Role
  children: ReactNode
}) {
  const session = useMemo(
    () =>
      user === null
        ? createSession({ user: null })
        : permissions.session({
            user: { id: user.uid, name: user.displayName ?? "", role },
            claims: { role },
            token: () => user.getIdToken(),
            locale,
          }),
    [user, role],
  )
  return (
    <DataLayer session={session} locale={locale}>
      {children}
    </DataLayer>
  )
}
```

- Without `definePermissions`, pass `can(action, subject)` to `createSession` yourself.
- `token()` is what `restService` and the upload transports send as `Authorization: Bearer …`.
- Reads are keyed by the session's organization and user. When either changes, the `DataLayer` drops every cached read before the next paint, so one user never sees another's rows.
- `useReauthenticate(handler)` registers a re-login or MFA dialog. Calls failing with `unauthorized` or `session-expired` wait for it and run again once it resolves `true`.

## Any auth provider: the `Session` contract

App SDK ships adapters for Better Auth and CASL, and a backend that owns its cookie has `backendSession`. Any other provider (Clerk, Auth0, Supabase, Firebase, Keycloak, your own JWT) needs no adapter from App SDK: a `Session` is a small read-only object, and the bridge is a function of yours, about ten lines.

| Member         | Required | What App SDK does with it                                                                                                                            |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user`         | yes      | `null` when nobody is signed in. Its `id` (else `uid`, `sub`, `userId` or `email`) keys every cached read.                                           |
| `can`          | yes      | `can(action, subject)` answers `true`, `false` or a refusal with the reason. Synchronous; never throw. `createSession` allows everything without it. |
| `organization` | no       | The active tenant. It keys the cache with the user, so switching organization drops what the other one read.                                         |
| `token`        | no       | `() => Promise<string \| undefined>`, sent as `Authorization: Bearer …` by `restService` and the upload transports.                                  |
| `subscribe`    | no       | `(listener) => unsubscribe`, for a session object whose `user`, `organization` or answers change in place.                                           |

Two ways to keep it current, pick one:

- **A new object per change** (the usual one): build the session in a `useMemo` over the provider's user, as below. The `DataLayer` sees the new object.
- **One live object**: getters that read the provider's latest state, plus `subscribe`. The `DataLayer` listens and re-renders, and drops cached reads when the user or organization changed.

```ts
// admin/auth-bridge.ts
import { createSession, ResourceAction, type Session } from "@eskais/app-sdk"

/** What your provider's client already gives you, whatever it calls it. */
export type ProviderUser = { id: string; name: string; orgId?: string | undefined; roles: readonly string[] }

const readOnly = { allowed: false, reason: "Your role can only read." } as const

export function sessionOf(
  user: ProviderUser | null,
  accessToken: () => Promise<string | undefined>,
): Session<ProviderUser> {
  if (user === null) return createSession<ProviderUser>({ user: null, can: () => false })
  return createSession({
    user,
    ...(user.orgId === undefined ? {} : { organization: user.orgId }),
    token: accessToken,
    can: (action) =>
      user.roles.includes("admin") || action === ResourceAction.list || action === ResourceAction.get || readOnly,
  })
}
```

- With `definePermissions`, return `permissions.session({ user, claims, organization, token })` instead: the claims (roles, ids) come from the provider's token or user, and the rules stay in one place (`references/permissions-and-nav.md`).
- On the server (Next.js), build the same session inside `nextSession` or `nextPermissionSession` from the request's cookie or header (`references/nextjs.md`).
- Signing in, signing out and refreshing the token stay with the provider. Before its sign-out, call `endSession` (below).

## A backend that owns the session: `backendSession`

Many backends keep the session themselves: `POST /api/session { email }` sets an httpOnly cookie, `GET /api/session` answers the user or 401, `DELETE /api/session` ends it. The app proxies `/api/*` on its own origin, so the cookie is first-party. `backendSession` is that contract, with no code of yours. The server and the browser both import it:

```ts
// admin/account.ts
import { backendSession, isOneOf, isRecord, valuesOf } from "@eskais/app-sdk"

import { Role, type User } from "./permissions"

const isUser = (value: unknown): value is User =>
  isRecord(value) &&
  typeof value.id === "string" &&
  typeof value.name === "string" &&
  isOneOf(valuesOf(Role), value.role)

export const account = backendSession<User>({
  user: (body) => (isRecord(body) && isUser(body.user) ? body.user : null),
})
```

| Member              | Does                                                                                                                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read({ backend })` | `GET`: the user, `null` on a 401; any other failure rejects (a backend that is down isn't a sign-out). The server passes the backend that forwards the request's cookie (`createBackend` from `@eskais/app-sdk/next/server`). |
| `signIn`            | An action: `POST` of `{ email, password? }`, resolves with the user. A 422 or Spring 400 keeps its field errors; a 401 or 403 becomes a validation failure coded `invalid_credentials`, never a session end.                  |
| `signOut`           | An action: `endSession("logout")` first (drafts flush, leases go back), then `DELETE`; a 401 counts as signed out.                                                                                                            |
| `reauthenticate`    | For `defineErrors({ reauthenticate })`: a 401 or `session-expired` on any call runs `endSession("expired")` and loads `signInPath?next=<the page>`.                                                                           |

- Options: `path` (`/api/session`), `signInPath` (`/sign-in`), `backend` (the browser's: `createBackendClient()`, same origin), `user` (parse the body; `body.user` by default), and `read`, `signIn`, `signOut` to replace a request when the backend's shape differs.
- `signInErrors(error, labels.session, otherwise)` words a failure: `required`, `unknown_email` and `invalid_credentials` from the catalog's `session`, other field errors as the backend wrote them.
- `createBackendClient({ baseUrl, headers, errors })` is the fetch under it, for your own calls: it joins the path, sends and reads JSON, and rejects with a `ServiceFailure` read from RFC 9457, `{ message, code, errors }` or Spring bodies.
- UI: the `nav-sign-in` block (`NavSignIn` for the page, `NavSignOut` for the shell). `AuthPage` alone is presentation only: no fields, submit or validation.
- In a client component, `useSession(account)` (from `@eskais/app-sdk/react`) gives the `DataLayer`'s session with `user` typed as `User | null`; `useSession<User>()` does the same without the account. Never cast `useSession().user`.

## Signing out: `endSession`

Call `endSession` from your Sign out button, before the auth library signs out. It runs every `onSessionEnd` listener and waits for their work:

- drafts with `FlushOn.sessionEnd` save;
- leases are given back;
- your own cleanup runs.

```ts
// admin/sign-out.ts
import { endSession, onSessionEnd, SessionEndReason } from "@eskais/app-sdk"

import { authClient } from "./better-auth-providers"

export const stopClearingFiles = onSessionEnd((ending) => ending.waitUntil(caches.delete("order-files")))

export async function signOut() {
  await endSession(SessionEndReason.logout)
  await authClient.signOut()
}
```

## When the session ends elsewhere: other tabs and revoked sessions

Two cases leave a tab signed in after the session is gone. App SDK covers both:

- **Another tab signed out or expired.** `shareSessionEnd({ onOtherTab })` listens while attached (`useSharedSessionEnd(options)` while a component is mounted). When another tab announces the end, this tab runs its own `onSessionEnd` work (drafts save, leases go back), then `onOtherTab(reason)`, where you sign it out or open the sign-in page. A tab announces with `announceSessionEnd(reason)` once it has signed out. The idle timeout shares its own ending already.
- **The backend revoked the session without a failed call** (a push, a websocket or SSE message, an admin's "sign out everywhere"). Call `expireSession()`: it runs every `onSessionEnd` work here, then tells the other tabs. Then sign out or go to the sign-in page. A 401 on a call takes the `reauthenticate` path instead (see `references/actions-and-errors.md`).

```tsx
// admin/session-sync.tsx
"use client"

import { expireSession, SessionEndReason } from "@eskais/app-sdk"
import { useSharedSessionEnd } from "@eskais/app-sdk/react"

import { signOut } from "./sign-out"

const toSignIn = () => window.location.assign("/sign-in")

export async function onSessionRevoked() {
  await expireSession()
  toSignIn()
}

export function SessionSync() {
  useSharedSessionEnd({ onOtherTab: (reason) => (reason === SessionEndReason.expired ? toSignIn() : void signOut()) })
  return null
}
```

With `backendSession`, all of it is built in: `signOut` announces after the `DELETE`, `reauthenticate` and `account.expire()` (for a revoked session) end the session in every tab, and `useSharedSessionEnd(account)` makes this tab follow the others to the sign-in page (`signInPath`, with `?next=` after an expiry). Mount it once, in the client providers.

## Idle timeout

`NavIdleTimeout` signs the person out after a while without activity in any of the app's tabs. A minute before, it shows a countdown with "Stay signed in" and "Sign out", in the catalog's words. Put it inside `NavShell`:

```tsx
// admin/idle.tsx
"use client"

import { useIdleHold } from "@eskais/app-sdk/react"

import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"

import { signOut } from "./sign-out"

const minute = 60_000

export function IdleSignOut({ onSignedOut }: { onSignedOut: () => void }) {
  return (
    <NavIdleTimeout
      after={15 * minute}
      warnFor={minute}
      onIdle={async () => {
        await signOut()
        onSignedOut()
      }}
    />
  )
}

export function UploadHold({ busy }: { busy: boolean }) {
  useIdleHold("upload", { enabled: busy })
  return null
}
```

- Activity in one tab counts for all of them (`crossTab`, on by default), and running out ends every tab.
- `useIdleHold(name, { enabled })` keeps the session while something must finish, such as an upload or a long form submit.
- Ending runs `endSession(SessionEndReason.idle)` first, so drafts are saved.
- `useIdleTimeout(options)` gives `{ status, secondsLeft, stay, end }` for a warning UI of your own. `IdleStatus.active` holds on the server and while hydrating. Outside React, `timeout.attach({ target })` listens for activity and returns the detach.

## Settings: `defineSettings`

Typed preferences: a schema, its defaults and a store.

- writes show at once and roll back if the store fails;
- every value is checked by the schema, and a stored value that no longer parses takes its default;
- changes show in the app's other tabs.

```ts
// admin/preferences.ts
import { cookiePreferences, defineSettings, SettingsScope } from "@eskais/app-sdk"
import { z } from "zod"

export const Density = { comfortable: "default", compact: "compact" } as const

export const preferences = defineSettings({
  id: "preferences",
  schema: z.object({
    density: z.enum(Density),
    pageSize: z.number().int().min(10).max(100),
    notificationEmail: z.email().or(z.literal("")),
  }),
  defaults: { density: Density.comfortable, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences({ prefix: "backoffice" }),
})

export const invoicing = defineSettings({
  id: "invoicing",
  schema: z.object({ dueDays: z.number().int().min(0) }),
  defaults: { dueDays: 30 },
  scope: SettingsScope.app,
})
```

- `SettingsScope.user` (the default) is the person's own. `SettingsScope.app` asks the session's `can` before a write, and shows read-only with the reason to those who may not.
- Texts come from the catalog's `settings.<key>` (`title`, `fields`, `descriptions`, `values`).
- With `cookiePreferences`, a Next.js layout reads the values with `readSettings` and passes them to `SettingsHydration`, so the first render already shows them (see `references/nextjs.md`).
- Settings kept as one backend record with a version (opening hours, an invoicing policy) take `version: "version"`: each save sends the version it read and takes the one the server answers. A save over someone else's keeps `conflict` in the snapshot, and `NavSettings` shows "These settings were changed by someone else." with Reload (`reload()`) and Save anyway (`saveAnyway()`). The store's `set` resolves with the saved record:

```ts
// admin/store-settings.ts
import { defineSettings, remotePreferences, SettingsScope } from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"

const clock = z.string().regex(/^\d{2}:\d{2}$/u)

export const storeSettings = defineSettings({
  id: "store",
  schema: z.object({ opening: clock, closing: clock }),
  defaults: { opening: "09:00", closing: "18:00" },
  scope: SettingsScope.app,
  version: "version",
  storage: remotePreferences({
    get: () => callJson(z.unknown(), "/api/store-settings", {}),
    set: (_key, value) =>
      callJson(z.unknown(), "/api/store-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
      }),
  }),
})
```

```tsx
// admin/settings-screen.tsx
"use client"

import { FormLayout } from "@eskais/app-sdk"
import { useSettings, useText } from "@eskais/app-sdk/react"

import { NavSettings } from "@/components/ui/nav-settings"
import { Switch } from "@/components/ui/switch"

import { Density, invoicing, preferences } from "./preferences"

export function SettingsScreen() {
  return (
    <div className="flex flex-col gap-section">
      <NavSettings
        settings={preferences}
        fields={["density", "pageSize", "notificationEmail"]}
        layout={FormLayout.grid}
      />
      <NavSettings settings={invoicing} />
    </div>
  )
}

export function DensityToggle() {
  const t = useText()
  const { values, set, allowed } = useSettings(preferences)
  return (
    <Switch
      aria-label={t("settings.preferences.fields.density")}
      checked={values.density === Density.compact}
      disabled={allowed !== true}
      onCheckedChange={(compact) => void set({ density: compact ? Density.compact : Density.comfortable })}
    />
  )
}
```

`NavSettings` draws the form from the schema with `ResourceForm`'s fields. Agents read `values()` and call `set({ … })`, which fails with the schema's or the permission's reason.

## Appearance: `defineAppearance`

The app's look as settings: colour scheme, theme, palette, density and radius, kept in the app's own store and checked against the themes and palettes it ships. Never write a theme toggle that sets `<html>` attributes or `localStorage` by hand.

```ts
// admin/appearance.ts
import {
  AppearanceColorScheme,
  AppearancePalette,
  AppearanceTheme,
  cookiePreferences,
  defineAppearance,
  remotePreferences,
} from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"

export const appearance = defineAppearance({
  themes: [AppearanceTheme.default, AppearanceTheme.glass],
  palettes: [AppearancePalette.neutral, AppearancePalette.blue],
  defaults: { colorScheme: AppearanceColorScheme.system },
  storage: cookiePreferences(),
  organization: {
    storage: remotePreferences({
      get: () => callJson(z.unknown(), "/api/appearance", {}),
      set: (_key, value) => callJson(z.unknown(), "/api/appearance", { method: "PUT", body: JSON.stringify(value) }),
    }),
  },
})

/** The organisation's look, for a server render: the same record the store reads. */
export const organizationLook = () => callJson(z.unknown(), "/api/appearance", {})
```

- Two levels. `appearance.organization` is app-scoped: it sets everyone's defaults, and a write asks the session's `can(SettingsAction.update, { resource: "settings", row: "appearance-organization" })`. `appearance.user` is the person's: each field is a value or `AppearanceChoice.inherit`, which follows the organisation's (all of them start there). Without `organization`, the person's fields start at `defaults`; `scope: SettingsScope.app` makes the one look the organisation's (`user` is then undefined).
- Both levels are plain `defineSettings`: `useSettings(appearance.user)`, `NavSettings`, `readSettings`, `version` and conflicts work as above.
- `appearance.getSnapshot()` (`useAppearance(appearance)` in React) is the look in effect: the person's field, else the organisation's, else the default. A stored value the app no longer ships falls through.
- `appearance.preview(SettingsScope.user, { theme: "glass" })` shows unsaved values until `preview(scope, undefined)`.
- Constants: `AppearanceColorScheme`, `AppearanceTheme`, `AppearancePalette`, `AppearanceDensity`, `AppearanceRadius`, `AppearanceField`, `AppearanceChoice`.

### Putting it on `<html>`

The package doesn't touch the page. Add the `nav-appearance` block, which brings the registry's `createAppearance`, and render `NavAppearanceProvider` once, near the root:

```tsx
// admin/appearance-provider.tsx
"use client"

import type { ReactNode } from "react"

import { NavAppearanceProvider } from "@/components/ui/nav-appearance"

import { appearance } from "./appearance"

export function AppearanceProvider({ children }: { children: ReactNode }) {
  return <NavAppearanceProvider appearance={appearance}>{children}</NavAppearanceProvider>
}
```

It calls `appearance.attach({ target: createAppearance(…) })`, so `.dark`, `data-color-scheme`, `data-theme`, `data-palette`, `data-density` and `data-radius` follow the look, previews and other tabs included. Any object with a `set(value)` per field is a target.

### The screen

```tsx
// admin/appearance-screen.tsx
"use client"

import { useText } from "@eskais/app-sdk/react"

import { NavAppearance } from "@/components/ui/nav-appearance"
import { SettingsPage, SettingsSection } from "@/components/ui/settings-page"

import { appearance } from "./appearance"

export function AppearanceScreen() {
  const t = useText()
  return (
    <SettingsPage>
      <SettingsSection id="appearance" title={t("appearanceScreen.title")}>
        <NavAppearance appearance={appearance} />
      </SettingsSection>
    </SettingsPage>
  )
}
```

`NavAppearance` needs the `DataLayer` (the session and the catalog) above it; `NavAppearanceProvider` doesn't.

`NavAppearance` shows the organisation's form only to a session that may update it, and the person's with an "Organisation default (Glass)" choice per field. Choices preview on `<html>` at once; Save keeps them, Discard or leaving drops them. A failed save keeps the change with the error; a versioned one shows the conflict with Reload and Save anyway. Words come from the catalog's `appearanceScreen`; a theme or palette of your own is named by `settings.appearance.values.theme.<name>`. Agents use its group: `set({ theme: "glass" })`, `set({ density: "compact" }, "app")`.

### No flash on a Next.js server

With `cookiePreferences`, the server renders the look:

```tsx
// app/layout.tsx
import { readAppearance } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { appearance, organizationLook } from "@/admin/appearance"

export default async function RootLayout({ children }: { children: ReactNode }) {
  const look = await readAppearance(appearance, { organization: await organizationLook() })
  return (
    <html lang="en" {...look.attributes} suppressHydrationWarning>
      <body>
        <SettingsHydration values={look.settings}>{children}</SettingsHydration>
      </body>
    </html>
  )
}
```

`look.attributes` holds `className` and the `data-*` attributes; `look.settings` hands the levels it read to the browser's first render. Pass `organization` when the server reads the organisation's look from the backend rather than a cookie. A `localPreferences` store can't be read on the server: a server-rendered page then shows the defaults until the browser applies the choice, so use cookies there.

## Preference stores

Small values by key: saved views, chosen columns, folded nav groups, drafts, settings and job ids. Every store has the same `get` and `set`, so any of them goes wherever one is asked for.

| Store                                   | Where                                                      |
| --------------------------------------- | ---------------------------------------------------------- |
| `localPreferences(prefix)`              | `localStorage`; never throws when storage is blocked       |
| `sessionPreferences(prefix)`            | this tab's `sessionStorage`                                |
| `cookiePreferences({ prefix, maxAge })` | one cookie per key, readable by a Next.js server component |
| `servicePreferences(service)`           | your server, through a resource's service                  |
| `remotePreferences({ get, set })`       | anything with those two methods                            |
| `memoryPreferences()`                   | tests and server renders                                   |

Give one to `DataLayer preferences` (columns, blocks), `defineNav preferences` (favourites, recents) and `defineSettings storage`. Create it once, in a `useState` initializer or at module scope.

## Confirm, alert and prompt from code: `useDialogs`

Promise-based dialogs in the `DataLayer`'s language, drawn by `NavDialogs` (which `NavShell` renders). Never hand-roll a confirm `Dialog`.

```tsx
// admin/void-invoice.tsx
"use client"

import { msg } from "@eskais/app-sdk"
import { useDialogs, useText } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

export function VoidInvoiceButton({ number, onVoid }: { number: string; onVoid: (reason: string) => Promise<void> }) {
  const t = useText()
  const dialogs = useDialogs()
  const voidInvoice = async () => {
    const confirmed = await dialogs.confirm({
      title: msg("invoices.voidTitle"),
      description: msg("invoices.voidDescription", { number }),
      destructive: true,
    })
    if (!confirmed) return
    const reason = await dialogs.prompt({ title: msg("invoices.voidReason"), required: true })
    if (reason !== null) await onVoid(reason)
  }
  return (
    <Button variant="destructive" onClick={() => void voidInvoice()}>
      {t("invoices.void")}
    </Button>
  )
}
```

A `destructive` confirm is red and carries `data-agent-confirm`, so an agent shows a person before pressing it. One dialog shows at a time, and the others wait in order.
