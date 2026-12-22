import { backendSession, createBackendClient } from "@eskais/app-sdk/auth"
import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { NavSignIn } from "@/components/ui/nav-sign-in"

const locale = defineLocale("en", { base: en })

type Account = { name: string; email: string }

const known: Account = { name: "Avery Quill", email: "avery@tasks.example" }

const fieldError = (code: string, message: string) =>
  Response.json(
    { message: "Validation failed.", code: "validation_failed", errors: [{ field: "email", code, message }] },
    { status: 422 },
  )

async function sessionApi(_input: RequestInfo | URL, init: RequestInit = {}) {
  const body: unknown = typeof init.body === "string" ? JSON.parse(init.body) : undefined
  const email = typeof body === "object" && body !== null && "email" in body ? String(body.email) : ""
  if (email !== known.email) return fieldError("unknown_email", "No account with this email.")
  return Response.json({ user: known })
}

const account = backendSession<Account>({ backend: createBackendClient({ fetch: sessionApi }) })

export default function NavSignInDemo() {
  const [user, setUser] = useState<Account | undefined>()
  if (user)
    return (
      <div className="flex flex-col items-start gap-items">
        <p className="text-body">Signed in as {user.name}. The app would now load the page asked for.</p>
        <Button variant="outline" onClick={() => setUser(undefined)}>
          Sign out
        </Button>
      </div>
    )
  return (
    <DataLayer locale={locale}>
      <NavSignIn
        session={account}
        as="div"
        headingLevel={2}
        description="Try avery@tasks.example, or any other email to see the backend's error."
        onSignedIn={(signedIn) => setUser(signedIn)}
        className="min-h-0"
      />
    </DataLayer>
  )
}
