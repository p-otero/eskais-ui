import { actionButtonCode, concurrencyCode, conflictCode, feedCode, optimisticCode } from "./data-samples"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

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

      <H2 id="optimistic">Optimistic updates</H2>
      <P>
        An action&apos;s <Code>optimistic</Code> gives the rows as they&apos;ll be. Every cached copy shows it at once:
        list pages, feeds and the record. Reloads already on their way stop first, so none lands over it. A failure puts
        each copy back, and the error toast says the change was undone (<Code>reverted</Code> in the catalog). After a
        success, the action&apos;s resource and its <Code>invalidates</Code> reload. That reload counts as this
        browser&apos;s own change, so <Code>NewRows.hold</Code> shows its rows at once.
      </P>
      <Pre code={optimisticCode} />

      <H2 id="action-button">An action as a button</H2>
      <P>
        <Code>ResourceActionButton</Code> from the <Code>resource-actions</Code> item turns any action into a button,
        for a record&apos;s side column, a card or a toolbar. It runs on a row, on rows (a bulk action) or on nothing (a
        global one), and handles the parts every such button needs:
      </P>
      <Ul>
        <li>it shows the run as pending, and a second press waits for the first;</li>
        <li>
          it&apos;s off with the reason from <Code>can</Code> and the session in its tooltip, also when it confirms or
          takes input;
        </li>
        <li>
          it confirms first (a destructive action carries <Code>data-agent-confirm</Code>) or asks for its input;
        </li>
        <li>it toasts the outcome with Undo, and words a failure by its reason.</li>
      </Ul>
      <Pre code={actionButtonCode} />

      <H2 id="feeds">Feeds and endless lists</H2>
      <P>
        <Code>useResourceFeed</Code> reads a resource page after page for feeds and narrow screens. It goes by cursor
        when the service reads by cursor and by page number otherwise, and lists each row once.
      </P>
      <H3 id="feeds-scope">Scoped to who&apos;s signed in</H3>
      <P>
        The session&apos;s organization and user (<Code>sessionScope</Code>) are part of a feed&apos;s and a list&apos;s
        query key, so switching user never shows the previous user&apos;s rows, not even for a frame. When the user
        changes, <Code>DataLayer</Code> also drops every App SDK read before the browser paints.
      </P>
      <Pre code={feedCode} />
    </>
  )
}
