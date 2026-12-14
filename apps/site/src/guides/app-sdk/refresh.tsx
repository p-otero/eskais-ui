import { refreshCode } from "./behaviour-samples"
import { countPollCode } from "./polling-samples"
import { refreshExamples } from "./examples/data"
import { Gallery } from "./gallery"
import { Code, H2, P, Pre } from "../../docs/prose"

export function AppSdkRefresh() {
  return (
    <>
      <H2 id="refresh">Keeping lists fresh</H2>
      <P>
        A resource&apos;s <Code>refresh</Code> says when its lists and records reload on their own: on focus, on
        reconnect, every so many milliseconds while shown, and how long data stays fresh. A list can change it for
        itself. When a reload in the background finds rows the table didn&apos;t show, the table doesn&apos;t move:
        those rows wait behind a &quot;3 new rows&quot; button, worded by the catalog&apos;s <Code>newRows</Code>, and
        pressing it puts them in. Rows that changed update in place, and the selection and the scroll stay. A reload
        after a change made in this browser shows every row at once.
      </P>
      <Pre code={refreshCode} />
      <P>
        A poll the server rate limits (a 429) keeps the rows on screen with no error, waits for the{" "}
        <Code>Retry-After</Code> the error carries as <Code>retryAt</Code>, and then polls at its interval again.{" "}
        <Code>usePollUntil</Code> and the error policy&apos;s retries wait for it too. A count that polls, like &quot;3
        new tickets&quot; from a backend&apos;s count endpoint, is <Code>useResourceCount</Code> with{" "}
        <Code>refresh.interval</Code>: it keeps the last count through a 429.{" "}
        <Code>ResourceTable footer=&quot;page&quot;</Code> says &quot;Page 2 of 16&quot; instead of the rows shown, in
        the data layer&apos;s language. A record&apos;s page polls at the resource&apos;s interval too, and{" "}
        <Code>useResource</Code> does when it&apos;s given <Code>refresh.interval</Code>.
      </P>
      <Pre code={countPollCode} />
      <Gallery id="refresh-examples" title="Refresh examples" examples={refreshExamples} />
    </>
  )
}
