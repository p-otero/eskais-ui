import { resourceExamples, viewExamples } from "./examples/data"
import { Gallery } from "./gallery"
import { A, Code, H2, P, Ul } from "../../docs/prose"

export function AppSdkResources() {
  return (
    <>
      <H2 id="resources">Resources</H2>
      <P>
        <Code>defineResource</Code> names a kind of record, its service and its fields. The rest is what differs: how a
        row is titled, which actions it has and what <Code>can</Code> refuses. The <A to="/docs/app-sdk">overview</A>{" "}
        walks through the first one; these are others a back office has.
      </P>
      <Ul>
        <li>
          <Code>restService</Code>, <Code>springService</Code>, <Code>readOnlyService</Code> or your own class behind
          the same contract; <Code>memoryService</Code> before there is a backend.
        </li>
        <li>
          <Code>softDelete</Code> turns Delete into archive and Restore, <Code>audit</Code> shows who changed a record
          and when, and <Code>staleTime</Code> says how long reads stay fresh.
        </li>
        <li>
          A field that says <Code>computed: true</Code> comes from the loaded row, through{" "}
          <Code>{"computed: { due: (row) => row.total - row.paid }"}</Code>: the table shows it where it&apos;s written,
          exports it and sorts it on the loaded page, and the backend never sees it.
        </li>
        <li>
          <Code>audit.history</Code> reads a record&apos;s revisions from your backend&apos;s audit, through{" "}
          <Code>restHistory</Code> or a source of your own: the fields each one changed, or what was done to the record
          (&quot;Leo Gil rejected it&quot;) with the comment.{" "}
          <A to="/docs/components/resource-history">Resource History</A> shows them as a timeline, a History tab on the
          record page, and View history in the rows&apos; menu when <Code>rowActions</Code> lists it.
        </li>
      </Ul>
      <Gallery id="resources-examples" title="Resource examples" examples={resourceExamples} />

      <H2 id="reads">Reads that aren&apos;t lists</H2>
      <P>
        A service says what it can do by what it has: <Code>restService</Code>, <Code>springService</Code> and{" "}
        <Code>memoryService</Code> write, <Code>readOnlyService</Code> doesn&apos;t, and one with <Code>get</Code> alone
        is one record: <Code>navItem(subscription)</Code> shows it at <Code>/subscription</Code>.{" "}
        <Code>ResourceTable</Code> and <Code>ResourcePage</Code> take a resource that lists, <Code>ResourceForm</Code>{" "}
        one that writes, so a mismatch fails to type-check rather than at the first save.
      </P>
      <Ul>
        <li>
          <Code>defineQuery</Code> names a read that isn&apos;t a list of rows (an overview, a quota, a health check):
          its key, how to read it, an optional schema and how often to refresh. A metric is one.
        </li>
        <li>
          <Code>queryOptionsOf(query, {"{ me }"})</Code> and <Code>mutationOptionsOf(action, {"{ me }"})</Code> from{" "}
          <Code>@eskais/app-sdk/query</Code> hand a query or an action to React Query, or to any of its adapters, with
          the session&apos;s checks and audit on every run. Unlike <Code>run</Code>, a mutation rejects when the action
          fails, since React Query&apos;s <Code>onError</Code> and retries need a thrown error: always a{" "}
          <Code>ServiceFailure</Code>, its <Code>message</Code> the person&apos;s sentence, <Code>cause</Code> what your
          service threw and <Code>decisionOf(error)</Code> the refusal behind it.
        </li>
      </Ul>

      <H2 id="views">Views, scopes and presets</H2>
      <P>
        A list&apos;s state (filter, search, sort, page, columns) is a view. <Code>ResourcePage</Code> makes one for
        you; <Code>useView</Code> or <Code>defineView</Code> make one you share between components. Scopes are tabs over
        the list with optional counts, presets are views the app ships, and saved views are the person&apos;s own, in
        this browser until you give the view a <Code>store</Code>.
      </P>
      <Gallery id="views-examples" title="View examples" examples={viewExamples} />
    </>
  )
}
