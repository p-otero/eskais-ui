import {
  formatCode,
  idleTimeout,
  sessionEnd,
  settingsCode,
  settingsNext,
  shortcutsCode,
  urlStateCode,
} from "./session-samples"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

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

      <H2 id="settings">Settings</H2>
      <P>
        <Code>defineSettings</Code> types a person&apos;s or the app&apos;s preferences with a schema and defaults. A
        stored field the schema rejects keeps its default. <Code>useSettings</Code> writes at once and rolls back with
        the error (in the catalog&apos;s words) if the store fails, and a change in one tab shows in the others. The
        storage is a <Code>PreferencesStore</Code>, the same one saved views, drafts and the sidebar use:{" "}
        <Code>localPreferences()</Code>, <Code>cookiePreferences()</Code>, <Code>servicePreferences(service)</Code> over
        a service shaped like a resource&apos;s, or the <Code>DataLayer</Code>&apos;s. App-wide settings (
        <Code>scope: SettingsScope.app</Code>) ask the session&apos;s <Code>can(&quot;settings.update&quot;)</Code>{" "}
        first. <Code>NavSettings</Code> draws the screen from the schema with the resource form&apos;s fields.
      </P>
      <Pre code={settingsCode} />
      <P>
        On Next.js, <Code>cookiePreferences</Code> lets a server component read the values, so the first render shows
        the chosen density, never the default and then a jump.
      </P>
      <Pre code={settingsNext} />

      <H2 id="shortcuts">Keyboard shortcuts</H2>
      <P>
        One manifest drives the keys, <Code>ShortcutsDialog</Code> and the palette. <Code>nav.shortcuts()</Code> puts
        each page&apos;s <Code>shortcut</Code> (grouped as the catalog&apos;s <Code>goTo</Code>) before the app&apos;s
        own. Plain keys never fire while someone types in a field, <Code>mod</Code> is ⌘ on Apple&apos;s platforms and
        Ctrl elsewhere, and a sequence&apos;s second key has 1.2 seconds. A shortcut whose <Code>when</Code> refuses
        lets the key through, leaves the palette, and <Code>run(id)</Code> returns why.
      </P>
      <Pre code={shortcutsCode} />

      <H2 id="url-state">State in the URL</H2>
      <P>
        <Code>useUrlState</Code> keeps typed state in the search params for filters and tabs outside a resource view,
        through the <Code>DataLayer</Code>&apos;s router (hash, TanStack Router or Next.js), so a link reproduces the
        screen. Values equal to their default stay out of the URL, other params stay, and a change replaces the history
        entry unless <Code>push</Code>. On Next.js the server reads the same params from <Code>searchParams</Code>.
      </P>
      <Pre code={urlStateCode} />

      <H2 id="formatting">Formatting</H2>
      <P>
        <Code>useFormat()</Code> and <Code>format(locale)</Code> format dates, times, relative times, numbers,
        currencies, percents, file sizes and lists with <Code>Intl</Code>, in the language and time zone of the{" "}
        <Code>Locale</Code> (<Code>defineLocale(code, {"{ timeZone }"})</Code>, <Code>fromNextIntl</Code>) or the{" "}
        <Code>DataLayer</Code>&apos;s <Code>timeZone</Code>; <Code>UTC</Code> without one, never the runtime&apos;s, so
        the server and the browser print the same text. A relative time depends on when it renders: until the page has
        hydrated <Code>useFormat</Code> prints the date, then the words. Messages&apos; <Code>{"{d, date}"}</Code> use
        the same zone.
      </P>
      <Pre code={formatCode} />
    </>
  )
}
