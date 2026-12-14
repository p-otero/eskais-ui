import { resourceExamples, viewExamples } from "./examples/data"
import { Gallery } from "./gallery"
import { A, Code, H2, P, Ul } from "../../docs/prose"

export function AppSdkResources() {
  return (
    <>
      <H2 id="resources">Resources</H2>
      <P>
        <Code>defineResource</Code> names a service and a schema; columns, fields and filters left out come from the
        schema, and everything else is what differs: how a row is titled, which columns sort, what a status&apos;s tone
        is, which actions it has and what <Code>can</Code> refuses. The <A to="/docs/app-sdk">overview</A> walks through
        the first one; these are others a back office has.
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
          <Code>audit.history</Code> reads a record&apos;s revisions from your backend&apos;s audit, through{" "}
          <Code>restHistory</Code> or a source of your own: the fields each one changed, or what was done to the record
          (&quot;Leo Gil rejected it&quot;) with the comment.{" "}
          <A to="/docs/components/resource-history">Resource History</A> shows them as a timeline, a View history row
          action and a History tab on the record page.
        </li>
      </Ul>
      <Gallery id="resources-examples" title="Resource examples" examples={resourceExamples} />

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
