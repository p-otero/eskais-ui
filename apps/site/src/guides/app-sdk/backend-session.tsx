import { lazy } from "react"

import { backendPagesCode, backendServerCode, backendSessionCode } from "./backend-session-samples"
import { LivePreview } from "./gallery"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

const SignInDemo = lazy(() => import("../../examples/nav-sign-in"))

export function AppSdkBackendSession() {
  return (
    <>
      <H2 id="backend-session">A backend that owns the session</H2>
      <P>
        When the backend keeps the session behind an httpOnly cookie and the app proxies <Code>/api/*</Code> on its own
        origin, <Code>backendSession</Code> is the whole contract: <Code>read</Code> the user (<Code>null</Code> on a
        401), a <Code>signIn</Code> and a <Code>signOut</Code> action, and a <Code>reauthenticate</Code> handler that
        ends the session when any call answers 401. The paths and the user&apos;s shape are options.
      </P>
      <Pre code={backendSessionCode} />
      <Ul>
        <li>
          A 422 or a Spring 400 keeps its field errors; a 401 to the sign-in is wrong credentials, never a session end.
        </li>
        <li>
          Signing out runs <Code>endSession</Code> first, so drafts flush and leases go back; a 401 counts as signed out
          already.
        </li>
        <li>
          A backend that is down isn&apos;t a sign-out: any failure other than a 401 makes <Code>read</Code> reject.
        </li>
      </Ul>
      <H3 id="backend-session-server">On the server</H3>
      <P>
        <Code>createBackend</Code> from <Code>@eskais/app-sdk/next/server</Code> calls the backend as the person: it
        forwards the request&apos;s cookie and language from server components, route handlers and server actions, reads
        JSON and rejects with a classified error. <Code>nextSessionGuard</Code> gives <Code>requireSession(path)</Code>,
        which redirects to the sign-in page with <Code>next</Code>, and <Code>signInPage(searchParams)</Code>, which
        sends a signed-in person on and never lets <Code>next</Code> leave the app&apos;s origin.
      </P>
      <Pre code={backendServerCode} />
      <H3 id="backend-session-pages">Guard, sign in, sign out</H3>
      <P>
        <Code>NavSignIn</Code> checks the email, posts it and shows the backend&apos;s errors on the field in the
        catalog&apos;s words, then loads <Code>next</Code>. <Code>NavSignOut</Code> carries{" "}
        <Code>data-agent-confirm</Code>. Rewrites are fixed at build time: for an address known only at run time,{" "}
        <Code>backendProxy</Code> serves <Code>app/api/[...path]/route.ts</Code>.
      </P>
      <Pre code={backendPagesCode} />
      <LivePreview label="Sign-in preview">
        <SignInDemo />
      </LivePreview>
    </>
  )
}
