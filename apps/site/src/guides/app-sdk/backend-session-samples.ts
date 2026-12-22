export const backendSessionCode = `// admin/account.ts: imported by the server and the browser
import { backendSession } from "@eskais/app-sdk/auth"
import { defineErrors } from "@eskais/app-sdk"

// POST /api/session { email } signs in, GET answers { user } or 401, DELETE signs out
export const account = backendSession<User>()

// A 401 from any call ends the session and opens /sign-in?next=<the page>
export const errors = defineErrors({ reauthenticate: account.reauthenticate })`

export const backendServerCode = `// next.config.ts: the browser calls its own origin, so the cookie stays first-party
import { backendRewrites } from "@eskais/app-sdk/auth"

export default { rewrites: async () => backendRewrites(process.env.BACKEND_URL!) }

// admin/session.ts
import { createBackend, nextSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

// Every call forwards the request's cookie and accept-language
export const serverBackend = createBackend({ baseUrl: process.env.BACKEND_URL! })

// The request's user, once per request, with the permissions the backend sent
export const getSession = nextSession(async () => {
  const user = await account.read(serverBackend)
  return user === null ? undefined : app.as(user)
})

export const { requireSession, signInPage } = nextSessionGuard(getSession, { home: "/projects" })`

export const backendPagesCode = `// app/(admin)/[[...path]]/page.tsx: a signed-out request goes to /sign-in?next=…
navPage(nav, { session: getSession, signIn: "/sign-in", services, render })

// app/(admin)/reports/page.tsx: a page of your own
export default async function ReportsPage() {
  await requireSession("/reports")
  …
}

// app/sign-in/page.tsx: next never leaves the app's origin
export default async function SignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <SignInScreen next={await signInPage(searchParams)} />
}

// admin/sign-in-screen.tsx ("use client"), and NavSignOut in NavShell's actions
<DataLayer locale={locale} errors={errors}>
  <NavSignIn session={account} next={next} />
</DataLayer>
<NavSignOut session={account} />`
