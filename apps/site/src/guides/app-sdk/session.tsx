import { lazy } from "react"

import { idleTimeout, sessionEnd, settingsCode, settingsNext, urlStateCode } from "./session-samples"
import { idleExamples, settingsExamples, urlStateExamples } from "./examples/session"
import { Gallery, LivePreview } from "./gallery"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

const IdleDemo = lazy(() => import("../../examples/nav-idle-timeout"))
const SettingsDemo = lazy(() => import("../../examples/nav-settings"))

export function AppSdkSession() {
  return (
    <>
      <H2 id="idle-timeout">Signing out when idle</H2>
      <P>
        <Code>NavIdleTimeout</Code> (or <Code>useIdleTimeout</Code> with a warning of your own) ends the session after{" "}
        <Code>after</Code> ms without activity, with a warning and its countdown <Code>warnFor</Code> ms before. One
        timer waits for the next change, never a tick each second; the countdown ticks only while the warning shows.
        Activity in any of the app&apos;s tabs counts in all of them (through <Code>BroadcastChannel</Code>, or{" "}
        <Code>localStorage</Code> where it&apos;s missing), and one tab running out signs every tab out.
      </P>
      <Pre code={idleTimeout} />
      <Ul>
        <li>
          While the warning shows, moving the mouse doesn&apos;t keep the session: only <Code>Stay signed in</Code>{" "}
          does, in every tab.
        </li>
        <li>
          A named hold (<Code>useIdleHold</Code>, <Code>sessionHolds.hold</Code>, <Code>timeout.hold</Code>) keeps every
          tab signed in until it&apos;s released.
        </li>
        <li>
          Sign out carries <Code>data-agent-confirm</Code>, so an agent asks a person first; Stay signed in
          doesn&apos;t.
        </li>
      </Ul>
      <H3 id="session-end">Before the session ends</H3>
      <P>
        <Code>endSession</Code> tells every <Code>onSessionEnd</Code> listener and waits for their{" "}
        <Code>waitUntil</Code> work, so drafts flush before the sign-out. The idle timeout calls it with{" "}
        <Code>SessionEndReason.idle</Code>; call it yourself before any other sign-out.
      </P>
      <Pre code={sessionEnd} />
      <LivePreview label="Idle timeout preview">
        <IdleDemo />
      </LivePreview>
      <Gallery id="idle-timeout-examples" title="Idle timeout examples" examples={idleExamples} />

      <H2 id="settings">Settings</H2>
      <P>
        <Code>defineSettings</Code> types a person&apos;s or the app&apos;s preferences with fields, the same functions
        a resource&apos;s take, and defaults. A stored value its field rejects keeps its default.{" "}
        <Code>useSettings</Code> writes at once and rolls back with the error (in the catalog&apos;s words) if the store
        fails, and a change in one tab shows in the others. The storage is a <Code>PreferencesStore</Code>, the same one
        saved views, drafts and the sidebar use: <Code>localPreferences()</Code>, <Code>cookiePreferences()</Code>,{" "}
        <Code>servicePreferences(service)</Code> over a service shaped like a resource&apos;s, or the{" "}
        <Code>DataLayer</Code>&apos;s. App-wide settings (<Code>scope: SettingsScope.app</Code>) ask the session&apos;s{" "}
        <Code>can(&quot;settings.update&quot;)</Code> first. <Code>NavSettings</Code> draws the screen from them.
      </P>
      <Pre code={settingsCode} />
      <P>
        On Next.js, <Code>cookiePreferences</Code> lets a server component read the values, so the first render shows
        the chosen density, never the default and then a jump.
      </P>
      <Pre code={settingsNext} />
      <LivePreview label="Settings preview">
        <SettingsDemo />
      </LivePreview>
      <Gallery id="settings-examples" title="Settings examples" examples={settingsExamples} />

      <H2 id="url-state">State in the URL</H2>
      <P>
        <Code>useUrlState</Code> keeps typed state in the search params for filters and tabs outside a resource view,
        through the <Code>DataLayer</Code>&apos;s router (hash, TanStack Router or Next.js), so a link reproduces the
        screen. Values equal to their default stay out of the URL, other params stay, and a change replaces the history
        entry unless <Code>push</Code>. On Next.js the server reads the same params from <Code>searchParams</Code>.
      </P>
      <Pre code={urlStateCode} />
      <Gallery id="url-state-examples" title="URL state examples" examples={urlStateExamples} />
    </>
  )
}
