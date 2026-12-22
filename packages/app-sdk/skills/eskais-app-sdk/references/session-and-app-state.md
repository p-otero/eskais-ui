# Session and app state

## Who is signed in

A `Session` only reads. With an auth library (Better Auth, Firebase Auth), signing in, signing out and refreshing tokens stay with it. When your backend owns the session behind a cookie, `backendSession` signs in and out for you: see "A backend that owns the session" below and the end-to-end recipe in `references/nextjs.md`. See `references/permissions-and-nav.md` for `can` and `has`.

The `DataLayer` acts as `app.as(user)`. Give it the person as your backend knows them, with the `permissions` its `GET /me` sends; given no `user`, it loads one with the app's `me()`, and every read waits for it, so the server is asked once, as the person:

```tsx
// admin/firebase-providers.tsx
"use client"

import { defineApp } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useMemo, type ReactNode } from "react"

import { locale } from "./locale"
import { Permission } from "./permissions"
import { customers, orders } from "./resources"

type FirebaseUserLike = { uid: string; displayName: string | null }
export type Member = { id: string; name: string; permissions: readonly string[] }

const app = defineApp({ resources: [customers, orders], permissions: Permission, locales: [locale] })

export function FirebaseProviders({
  user,
  permissions,
  children,
}: {
  user: FirebaseUserLike | null
  permissions: readonly string[]
  children: ReactNode
}) {
  const member = useMemo(
    () => (user === null ? null : { id: user.uid, name: user.displayName ?? "", permissions }),
    [user, permissions],
  )
  return (
    <DataLayer app={app} user={member}>
      {children}
    </DataLayer>
  )
}
```

- The same user object gives the same session: keep it stable (a `useMemo`, as here).
- `has(Permission.x)` reads the user's `permissions`. They come from the backend, never from a role table in the browser: with `defineApp({ me: () => api.me() })` and no `user`, the `DataLayer` reads them itself.
- The provider's token has one place in the browser: `defineApp({ token: () => auth.getToken() })`. It's read before each call, `me` gets it (`me: ({ token }) => api.me(token)`), and every REST service of the app (resources, actions' `request`s, uploads, history, notifications) sends it as `Authorization: Bearer …`. A server acts with the request's own: `app.as(user, { token })`. A service's `headers` set any other header; `Authorization` is the token's.
- Reads are keyed by the session's tenant and user. When either changes, the `DataLayer` drops every cached read before the next paint, so one user never sees another's rows.
- `useReauthenticate(handler)` registers a re-login or MFA dialog. Calls failing with `unauthorized` or `session-expired` wait for it and run again once it resolves `true`.

## Any auth provider: the `Session` contract

App SDK ships an adapter for Better Auth, and a backend that owns its cookie has `backendSession`. Any other provider (Clerk, Auth0, Supabase, Firebase, Keycloak, your own JWT) needs no adapter: the `DataLayer` takes the user, and a `Session` of your own, for a server handler or a test, is `createSession`.

| Member      | Required | What App SDK does with it                                                                                                        |
| ----------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `user`      | yes      | `null` when nobody is signed in. Its `id` (else `uid`, `sub`, `userId` or `email`) keys every cached read.                       |
| `has`       | yes      | `has(permission)`: whether the person holds a name `GET /me` sent. `createSession` reads `permissions`, else `user.permissions`. |
| `tenant`    | no       | The active tenant. It keys the cache with the user, so switching tenant drops what the other one read.                           |
| `subscribe` | no       | `(listener) => unsubscribe`, for a session object whose `user` or `tenant` change in place.                                      |

```ts
// admin/auth-bridge.ts
import { createSession, type Session } from "@eskais/app-sdk"

/** What your provider's client already gives you, and the permissions your backend sent for the person. */
export type ProviderUser = { id: string; name: string; orgId?: string | undefined; permissions: readonly string[] }

export function sessionOf(user: ProviderUser | null): Session<ProviderUser> {
  return createSession({ user, ...(user?.orgId === undefined ? {} : { tenant: user.orgId }) })
}
```

- In the browser, give the user to the `DataLayer` (`<DataLayer app={app} user={user}>`) and the token to `defineApp({ token })`.
- Never compute permissions from roles in the browser: the backend answers them in `GET /me`, and decides again on every call (`references/permissions-and-nav.md`).
- On the server (Next.js), read the user inside `nextSession` from the request's cookie or header and return `app.as(user)` (`references/nextjs.md`).
- Signing in, signing out and refreshing the token stay with the provider. Before its sign-out, call `endSession` (below).

## A backend that owns the session: `backendSession`

Many backends keep the session themselves: `POST /api/session { email }` sets an httpOnly cookie, `GET /api/session` answers the user or 401, `DELETE /api/session` ends it. The app proxies `/api/*` on its own origin, so the cookie is first-party. `backendSession` is that contract, with no code of yours. The server and the browser both import it:

```ts
// admin/account.ts
import { backendSession } from "@eskais/app-sdk/auth"
import { z } from "zod"

import type { User } from "./app"

const user = z.object({ id: z.string(), name: z.string(), permissions: z.array(z.string()) })
const isUser = (value: unknown): value is User => user.safeParse(value).success

export const account = backendSession<User>({
  user: (body) => {
    const found = z.object({ user: z.unknown() }).safeParse(body).data?.user
    return isUser(found) ? found : null
  },
})
```

| Member              | Does                                                                                                                                                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read({ backend })` | `GET`: the user, `null` on a 401; any other failure rejects (a backend that is down isn't a sign-out). The server passes the backend that forwards the request's cookie (`createBackend` from `@eskais/app-sdk/next/server`). |
| `signIn`            | An action: `POST` of `{ email, password? }`, resolves with the user. A 422 or Spring 400 keeps its field errors; a 401 or 403 becomes a validation failure coded `invalid_credentials`, never a session end.                  |
| `signOut`           | An action: `endSession("logout")` first (drafts flush, leases go back), then `DELETE`; a 401 counts as signed out.                                                                                                            |
| `reauthenticate`    | For `defineErrors({ reauthenticate })`: a 401 or `session-expired` on any call runs `endSession("expired")` and loads `signInPath?next=<the page>`.                                                                           |

- Options: `path` (`/api/session`), `signInPath` (`/sign-in`), `backend` (the browser's: `createBackendClient()`, same origin), `user` (parse the body; `body.user` by default), and `read`, `signIn`, `signOut` to replace a request when the backend's shape differs.
- The `nav-sign-in` block words a failure: `required`, `unknown_email` and `invalid_credentials` from the catalog's `session`, other field errors as the backend wrote them.
- `createBackendClient({ baseUrl, headers, errors, errorFormat })` is the fetch under it, for your own calls: it joins the path, sends and reads JSON, and rejects with a `ServiceFailure` read from RFC 9457, `{ message, code, errors }` (also under `error`, with `fields`) or Spring bodies. A backend with a shape of its own gets one `ErrorParser`, passed as `errorFormat` here and to its services.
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
import { useSharedSessionEnd } from "@eskais/app-sdk/auth/react"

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

import { useIdleHold } from "@eskais/app-sdk/auth/react"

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
import { defineValues, TextFormat } from "@eskais/app-sdk"
import { cookiePreferences, defineSettings, SettingsScope } from "@eskais/app-sdk/settings"

import { choice, number, text } from "@/components/ui/fields"

export const density = defineValues({ default: "Comfortable", compact: "Compact" })

export const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density" }),
    pageSize: number({ label: "Rows per page", integer: true, min: 10, max: 100 }),
    notificationEmail: text({ label: "Email for notices", format: TextFormat.email }),
  },
  defaults: { density: density.values.default, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences({ prefix: "backoffice" }),
})

export const invoicing = defineSettings({
  id: "invoicing",
  label: "Invoicing",
  fields: { dueDays: number({ label: "Days to pay", integer: true, min: 0 }) },
  defaults: { dueDays: 30 },
  scope: SettingsScope.app,
})
```

- `SettingsScope.user` (the default) is the person's own. `SettingsScope.app` asks the settings' `can` (`({ has }) => has(Permission.settingsUpdate)`; everyone without it) before a write, and shows read-only with the reason to those who may not.
- The fields are the ones a resource takes, so `NavSettings` draws their controls and checks them. A rule over several is `check: (values) => ({ … })`. A 422's field errors show at their fields.
- Another language is `translate(preferences, "es", { title: "Preferencias", fields: { … } })`.
- With `cookiePreferences`, a Next.js layout reads the values with `readSettings` and passes them to `SettingsHydration`, so the first render already shows them (see `references/nextjs.md`).
- Settings kept as one backend record with a version (opening hours, an invoicing policy) take `version: "version"`: each save sends the version it read and takes the one the server answers. A save over someone else's keeps `conflict` in the snapshot, and `NavSettings` shows "These settings were changed by someone else." with Reload (`reload()`) and Save anyway (`saveAnyway()`). The store's `set` resolves with the saved record:

```ts
// admin/store-settings.ts
import { defineSettings, remotePreferences, SettingsScope } from "@eskais/app-sdk/settings"
import { z } from "zod"

import { time } from "@/components/ui/fields"

import { callJson } from "./http"

export const storeSettings = defineSettings({
  id: "store",
  label: "Store",
  fields: { opening: time({ label: "Opens" }), closing: time({ label: "Closes" }) },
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

import { DecisionKind, FormLayout } from "@eskais/app-sdk"
import { useSettings } from "@eskais/app-sdk/settings/react"

import { NavSettings } from "@/components/ui/nav-settings"
import { Switch } from "@/components/ui/switch"

import { density, invoicing, preferences } from "./preferences"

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
  const { values, set, decision } = useSettings(preferences)
  return (
    <Switch
      aria-label="Compact"
      checked={values.density === density.values.compact}
      disabled={decision.kind !== DecisionKind.allowed}
      onCheckedChange={(compact) => void set({ density: compact ? density.values.compact : density.values.default })}
    />
  )
}
```

`NavSettings` draws the form with the fields' own controls. Agents read `values()` and call `set({ … })`, which fails with the schema's or the permission's reason.

## Appearance: `defineAppearance`

The app's look as settings: colour scheme, theme, palette, density and radius, kept in the app's own store and checked against the themes and palettes it ships. Never write a theme toggle that sets `<html>` attributes or `localStorage` by hand.

```ts
// admin/appearance.ts
import { cookiePreferences, remotePreferences } from "@eskais/app-sdk/settings"
import { AppearanceColorScheme, AppearancePalette, AppearanceTheme, defineAppearance } from "@eskais/app-sdk/appearance"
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

- Two levels. `appearance.organization` is app-scoped: it sets everyone's defaults, and a write asks its `can`, `organization: { storage, can: ({ has }) => has(Permission.appearanceUpdate) }` (everyone without it; the server decides). `appearance.user` is the person's: each field is a value or `AppearanceChoice.inherit`, which follows the organisation's (all of them start there). Without `organization`, the person's fields start at `defaults`; `scope: SettingsScope.app` makes the one look the organisation's (`user` is then undefined), and takes the same `can` for its writes: `defineAppearance({ scope: SettingsScope.app, can: ({ has }) => has(Permission.appearanceUpdate) })`.
- Both levels are plain `defineSettings`: `useSettings(appearance.user)`, `NavSettings`, `readSettings`, `version` and conflicts work as above.
- `appearance.getSnapshot()` (`useAppearance(appearance)` in React) is the look in effect: the person's field, else the organisation's, else the default. A stored value the app no longer ships falls through.
- `appearance.preview(SettingsScope.user, { theme: "glass" })` shows unsaved values until `preview(scope, undefined)`.
- Constants: `AppearanceColorScheme`, `AppearanceTheme`, `AppearancePalette`, `AppearanceDensity`, `AppearanceRadius`, `AppearanceField`, `AppearanceChoice`.
- Pass `themes` and `palettes` with the ones the app's CSS installs. Without them every Eskais UI theme and palette is offered, and in development `attach` warns once about each one no stylesheet on the page styles.
- `@eskais/app-sdk/appearance` has the same `defineAppearance` (and the preference stores) without the package's catalog and error policy in the first bytes: about 7 KB gzip instead of 18. They load the first time a text is needed, a refused value's reason or a failed write's error. Use it on a page that has no `DataLayer`.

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

### A menu instead of a screen

For a look that changes in one place, with no Save and no `DataLayer`, add the `nav-appearance-menu` block: a button that opens segmented controls, each applied and kept as it changes. Words are props; only the fields and values you word show.

```tsx
// admin/appearance-button.tsx
"use client"

import { NavAppearanceMenu } from "@/components/ui/nav-appearance-menu"

import { appearance } from "./appearance"

export function AppearanceButton() {
  return (
    <NavAppearanceMenu
      appearance={appearance}
      label="Appearance"
      fields={{
        colorScheme: { label: "Colours", options: { system: "System", light: "Light", dark: "Dark" } },
        density: { label: "Density", options: { default: "Comfortable", compact: "Compact" } },
      }}
    />
  )
}
```

It brings `NavAppearanceProvider` (`@/components/ui/nav-appearance-provider`), which keeps `<html>` in step. A change the store refuses stays unapplied, with the reason under the fields.

### No flash on a Next.js server

With `cookiePreferences`, the server renders the look:

```tsx
// app/layout.tsx
import { readAppearance } from "@eskais/app-sdk/next/server"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"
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

### No flash without a server

A static, client-only or cached page puts the stored look on `<html>` before the first paint with `appearance.script()`, an inline script for `<head>`. It reads the levels kept in `localPreferences`, `sessionPreferences` or `cookiePreferences`; a level kept elsewhere shows the defaults until `attach`.

```tsx
// admin/head.tsx
import { AppearanceScript } from "@eskais/app-sdk/settings/react"

import { appearance } from "./appearance"

export function Head({ nonce }: { nonce?: string }) {
  return (
    <head>
      <AppearanceScript appearance={appearance} nonce={nonce} />
    </head>
  )
}
```

The script is the same for every visitor: a CSP allows it by the request's `nonce`, or by its hash, `await appearance.scriptHash()` (`'sha256-…'`) in `script-src`. Without React, write `appearance.script()` into a `<script>` at build time.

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

Give one to `DataLayer preferences` (columns, blocks), `defineNav preferences` (favourites, recents) and `defineSettings storage`. Create it once, at module scope. For this browser's `localStorage`, `DataLayer` takes the prefix alone: `<DataLayer preferences="backoffice">`.

## Confirm, alert and prompt from code: `useDialogs`

Promise-based dialogs in the `DataLayer`'s language, drawn by `NavDialogs` (which `NavShell` renders). Never hand-roll a confirm `Dialog`.

```tsx
// admin/void-invoice.tsx
"use client"

import { defineWords } from "@eskais/app-sdk"
import { useDialogs, useText } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

const words = defineWords("void-invoice", {
  void: "Void",
  title: "Void this invoice?",
  description: "{number} stops counting. This can't be undone.",
  reason: "Why?",
})

export function VoidInvoiceButton({ number, onVoid }: { number: string; onVoid: (reason: string) => Promise<void> }) {
  const t = useText()
  const dialogs = useDialogs()
  const voidInvoice = async () => {
    const confirmed = await dialogs.confirm({
      title: words.title,
      description: words.description({ number }),
      tone: "destructive",
    })
    if (!confirmed) return
    const reason = await dialogs.prompt({ title: words.reason, required: true })
    if (reason !== null) await onVoid(reason)
  }
  return (
    <Button variant="destructive" onClick={() => void voidInvoice()}>
      {t(words.void)}
    </Button>
  )
}
```

A `destructive` confirm is red and carries `data-agent-confirm`, so an agent shows a person before pressing it. One dialog shows at a time, and the others wait in order.
