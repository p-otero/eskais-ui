import { action } from "../app-sdk-samples"
import { bulkAction } from "./behaviour-samples"
import { actionButtonCode } from "./data-samples"
import { actionExamples, bulkExamples, buttonExamples } from "./examples/actions"
import { Gallery } from "./gallery"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkActions() {
  return (
    <>
      <H2 id="actions">Actions</H2>
      <P>
        An action is something a person or an agent does to rows, or to nothing in particular: approve, refund, archive,
        close the month. <Code>can</Code> on the resource, the action&apos;s own <Code>can</Code> and the session&apos;s
        permissions decide what shows and what runs. A refusal carries its reason: the button is off with it in a
        tooltip, and an agent&apos;s step fails with it.
      </P>
      <Pre code={action} />
      <Ul>
        <li>
          <Code>scope</Code> places it: a row&apos;s menu, the selection bar, or the page header and the palette (
          <Code>ActionScope.global</Code>).
        </li>
        <li>
          <Code>request</Code> replaces <Code>run</Code> for an endpoint of the backend&apos;s own,{" "}
          <Code>{'{ path: "{id}/approve" }'}</Code>: it goes through the resource&apos;s service, and the record it
          answers updates the page without another read.
        </li>
        <li>
          <Code>input</Code> takes a schema and asks for it in a dialog; <Code>confirm</Code> asks first, and a
          destructive one carries <Code>data-agent-confirm</Code>. A <Code>msg()</Code> in the confirmation gets{" "}
          <Code>{"{ count }"}</Code>, the rows it runs on: &quot;Close 3 tickets?&quot;.
        </li>
        <li>
          <Code>can(row, session)</Code> gets the signed-in person, so &quot;only its owner can cancel it&quot; is one
          line of the action, refused with the reason.
        </li>
        <li>
          <Code>undo</Code> adds Undo to the toast, <Code>invalidates</Code> refreshes other resources and{" "}
          <Code>concurrency</Code> says what a second press does while one runs.
        </li>
      </Ul>
      <Gallery id="actions-examples" title="Action examples" examples={actionExamples} />

      <H2 id="bulk-actions">Bulk actions</H2>
      <P>
        <Code>defineBulkAction</Code> changes one row at a time with <Code>each</Code>, as many at once as{" "}
        <Code>parallel</Code> allows, and reports each row: which changed and which didn&apos;t, with their reasons. The
        failed rows stay selected and only they run again.
      </P>
      <Pre code={bulkAction} />
      <P>
        A backend that changes the whole selection in one call, answering a count, takes a <Code>defineAction</Code>{" "}
        with the bulk scope instead: its <Code>request</Code> posts the selected ids once and <Code>success</Code> words
        the count it answered.
      </P>
      <Gallery id="bulk-actions-examples" title="Bulk action examples" examples={bulkExamples} />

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
      <Gallery id="action-button-examples" title="Button examples" examples={buttonExamples} />

      <H2 id="agents-and-approvals">Agents, approvals and the audit log</H2>
      <P>
        An agent works for a person: <Code>session.actAs(agent, {"{ permissions }"})</Code> gives it the person&apos;s
        session narrowed to a grant, read-only or a list of actions, and a refusal says the grant is why. An
        action&apos;s <Code>preview</Code> says what it would change, shown in the confirm step and readable by an
        agent, without committing anything.
      </P>
      <Ul>
        <li>
          <Code>defineApprovals</Code> makes some calls wait for a person, by actor or amount: the agent&apos;s step
          fails with &quot;it&apos;s waiting for a person&apos;s approval&quot;, and approving runs the call once, after
          asking again whether whoever asked may still do it and whether its records changed. The{" "}
          <Code>resource-approvals</Code> item lists them with their preview, Approve and Reject.
        </li>
        <li>
          <Code>defineAudit</Code> records who did what, the agent and the person it acts for, and how it ended, with
          secrets hidden. The <Code>resource-audit-log</Code> item shows the log with filters and a search.
        </li>
      </Ul>
    </>
  )
}
