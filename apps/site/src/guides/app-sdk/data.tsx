import { concurrencyCode, conflictCode, feedCode, optimisticCode } from "./data-samples"
import { concurrencyExamples, feedExamples, optimisticExamples } from "./examples/data"
import { Gallery } from "./gallery"
import { Code, H2, H3, P, Pre } from "../../docs/prose"

export function AppSdkData() {
  return (
    <>
      <H2 id="edit-conflicts">Edit conflicts</H2>
      <P>
        A resource&apos;s <Code>concurrency</Code> says how to read a record&apos;s version: its <Code>updatedAt</Code>,
        a version number or an ETag. Updates and deletes send it, as <Code>If-Match</Code> or a field in the body, and a
        newer record on the server fails them with an <Code>EditConflict</Code> that carries it. Only a real conflict
        counts as one: a 412, a conflict that carries the server&apos;s record, or a reason that says{" "}
        <Code>edit-conflict</Code> (also from <Code>defineErrors</Code>&apos; <Code>codes</Code>). A 409 for a taken
        slug, or Firebase&apos;s <Code>failed-precondition</Code>, stays an ordinary <Code>conflict</Code>.
      </P>
      <Pre code={concurrencyCode} />
      <P>
        <Code>ResourceForm</Code> settles it in <Code>ResourceConflictDialog</Code>: each field that differs with yours,
        theirs and the original, and &quot;keep mine&quot;, &quot;take theirs&quot; or a merge chosen field by field. A
        field only the other person changed starts on theirs. Agents get <Code>choose</Code>, <Code>keepMine</Code>,{" "}
        <Code>takeTheirs</Code> and <Code>merge</Code>, refused with why. Outside the form, the same pieces:
      </P>
      <Pre code={conflictCode} />
      <Gallery id="edit-conflicts-examples" title="Edit conflict examples" examples={concurrencyExamples} />

      <H2 id="optimistic">Optimistic updates</H2>
      <P>
        An action&apos;s <Code>optimistic</Code> gives the rows as they&apos;ll be. Every cached copy shows it at once:
        list pages, feeds and the record. Reloads already on their way stop first, so none lands over it. A failure puts
        each copy back, and the error toast says the change was undone (<Code>reverted</Code> in the catalog). After a
        success, the action&apos;s resource and its <Code>invalidates</Code> reload. That reload counts as this
        browser&apos;s own change, so <Code>NewRows.hold</Code> shows its rows at once.
      </P>
      <Pre code={optimisticCode} />
      <Gallery id="optimistic-examples" title="Optimistic update examples" examples={optimisticExamples} />

      <H2 id="feeds">Feeds and endless lists</H2>
      <P>
        <Code>useResourceFeed</Code> reads a resource page after page for feeds and narrow screens. It goes by cursor
        when the service reads by cursor and by page number otherwise, and lists each row once.
      </P>
      <H3 id="feeds-scope">Scoped to who&apos;s signed in</H3>
      <P>
        The session&apos;s organization and user (<Code>sessionScope</Code>) are part of every App SDK query key (feeds,
        lists, records, counts), so switching user never shows the previous user&apos;s rows, not even for a frame. When
        the user changes, <Code>DataLayer</Code> also drops every read of the previous user, and nothing is read again
        with their token.
      </P>
      <Pre code={feedCode} />
      <Gallery id="feeds-examples" title="Feed examples" examples={feedExamples} />
    </>
  )
}
