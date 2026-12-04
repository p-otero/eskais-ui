import { nav } from "../app-sdk-samples"
import { navExamples, shortcutExamples } from "./examples/navigation"
import { Gallery } from "./gallery"
import { shortcutsCode } from "./session-samples"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkNavigation() {
  return (
    <>
      <H2 id="navigation">Navigation</H2>
      <P>
        <Code>defineNav</Code> is one manifest for the sidebar, the bottom bar, the breadcrumb, the palette and{" "}
        <Code>document.title</Code>. <Code>navItem(resource)</Code> takes a resource&apos;s label, icon and list path; a
        page of your own is an item with <Code>to</Code>. Each item&apos;s <Code>can</Code> asks the session, so an
        entry the person can&apos;t open never shows.
      </P>
      <Pre code={nav} />
      <Ul>
        <li>
          A <Code>badge</Code> is a number or a <Code>count(resource, filter)</Code> that follows the resource&apos;s
          changes.
        </li>
        <li>
          A <Code>collapsible</Code> group folds, is remembered in <Code>preferences</Code> and opens by itself when the
          current page is in it; favourites and recent pages are kept the same way.
        </li>
        <li>
          <Code>mobile</Code> puts an item in the bottom bar on a phone; the rest go behind More.
        </li>
      </Ul>
      <Gallery id="navigation-examples" title="Navigation examples" examples={navExamples} />

      <H2 id="shortcuts">Keyboard shortcuts</H2>
      <P>
        One manifest drives the keys, <Code>ShortcutsDialog</Code> and the palette. <Code>nav.shortcuts()</Code> puts
        each page&apos;s <Code>shortcut</Code> (grouped as the catalog&apos;s <Code>goTo</Code>) before the app&apos;s
        own. Plain keys never fire while someone types in a field, <Code>mod</Code> is ⌘ on Apple&apos;s platforms and
        Ctrl elsewhere, and a sequence&apos;s second key has 1.2 seconds. A shortcut whose <Code>when</Code> refuses
        lets the key through, leaves the palette, and <Code>run(id)</Code> returns why.
      </P>
      <Pre code={shortcutsCode} />
      <Gallery id="shortcuts-examples" title="Shortcut examples" examples={shortcutExamples} />
    </>
  )
}
