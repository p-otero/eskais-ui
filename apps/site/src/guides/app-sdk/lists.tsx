import {
  listFiltersCode,
  listSummaryCode,
  noPageTableCode,
  plainDateCode,
  resourceOptionsCode,
  scopedResourceCode,
} from "./lists-samples"
import { Code, H2, H3, P, Pre } from "../../docs/prose"

export function AppSdkLists() {
  return (
    <>
      <H2 id="lists">Lists, options and nested records</H2>
      <P>
        A select fed by a small resource reads all of it: <Code>useResourceOptions</Code> reads every page at the
        service&apos;s largest size, up to <Code>max</Code>, and caches the rows per filter and session. Past{" "}
        <Code>max</Code> it says <Code>truncated</Code> and warns in development. <Code>ResourceCombobox all</Code> does
        the same inside a form.
      </P>
      <Pre code={resourceOptionsCode} />
      <H3 id="lists-nested">A collection under a parent</H3>
      <P>
        A <Code>{"{name}"}</Code> in a service&apos;s path comes from the list&apos;s filter or the create&apos;s body
        and leaves the query. A resource with a <Code>scope</Code> is listed under its parent: <Code>tasks.at(7)</Code>{" "}
        lists project 7&apos;s tasks, sends its id on create, drops the project&apos;s column, and its pages start at{" "}
        <Code>/projects/7/tasks</Code>. A column with <Code>link</Code> links each row to its page.
      </P>
      <Pre code={scopedResourceCode} />
      <H3 id="lists-filters">Filters and tables</H3>
      <P>
        Besides selects and ranges, the blocks draw a checkbox filter, a filter&apos;s own &quot;All&quot; choice, and
        tokens such as Me and Unassigned before a resource&apos;s rows. A resource with no page per record gets a table
        whose rows don&apos;t open and whose actions sit in the row. A path no resource has shows a not-found page.
      </P>
      <Pre code={listFiltersCode} />
      <Pre code={noPageTableCode} />
      <H3 id="lists-summary">Totals and counts beside the rows</H3>
      <P>
        An endpoint that answers more than its rows (slots in use, an amount over the whole filter) declares it once as
        the resource&apos;s <Code>summary</Code>. A schema checks and types it, and it is cached and refreshed with its
        page. <Code>ResourceTable</Code> shows its sentence and figures above the table and its <Code>totals</Code> in a
        last row; <Code>useResourceList</Code> returns it.
      </P>
      <Pre code={listSummaryCode} />
      <H3 id="lists-days">Calendar days</H3>
      <P>
        A <Code>YYYY-MM-DD</Code> value is a day, not an instant: <Code>fmt.date</Code> and <Code>fmt.day</Code> print
        it as that day in every zone, and <Code>plainDate</Code> adds days and compares them without one.
      </P>
      <Pre code={plainDateCode} />
    </>
  )
}
