import { action } from "../app-sdk-samples"
import { bulkAction } from "./behaviour-samples"
import { actionButtonCode, partHooksCode } from "./data-samples"
import { actionExamples, bulkExamples, buttonExamples } from "./examples/actions"
import { Gallery } from "./gallery"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkActions() {
  return (
    <>
      <H2 id="actions">Actions</H2>
      <P>
        An action is something a person or an agent does to rows, or to nothing in particular: approve, refund, archive,
        close the month. <Code>can</Code> on the resource and the action&apos;s own <Code>can</Code>, with the
        permissions the backend sends, decide what shows and what runs. A refusal carries its reason: the button is off
        with it in a tooltip, and an agent&apos;s step fails with it.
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
          <Code>input</Code> takes fields, the same functions a resource&apos;s take, and asks for them in a dialog;{" "}
          <Code>confirm</Code> asks first, and a destructive one carries <Code>data-agent-confirm</Code>. Its sentence
          gets <Code>{"{ count }"}</Code>, the rows it runs on: &quot;Close 3 tickets?&quot;.
        </li>
        <li>
          <Code>check(values, {"{ row }"})</Code> is for a rule over several fields or the row, and answers{" "}
          <Code>{"{ amount: words.overTotal }"}</Code>. It runs once each field passes its own, in the form and again on
          every run. <Code>hidden</Code> leaves a field out by the other values.
        </li>
        <li>
          <Code>{"can({ row, user, has })"}</Code> gets the signed-in person, so &quot;only its owner can cancel
          it&quot; is one line of the action, refused with the reason.
        </li>
        <li>
          <Code>undo</Code> adds Undo to the toast, <Code>invalidates</Code> refreshes other resources and{" "}
          <Code>concurrency</Code> says what a second press does while one runs.
        </li>
      </Ul>
      <Gallery id="actions-examples" title="Action examples" examples={actionExamples} />

      <H2 id="one-way-to-run">One way to run</H2>
      <P>
        An action runs one way, for a person, an agent and a test alike:{" "}
        <Code>{"app.as(user).run(action, { on, input })"}</Code>. It checks the input against the action&apos;s fields,
        so a field error sends nothing; checks with that input, as anonymous when nobody is signed in; applies the
        action&apos;s concurrency; calls it; turns a 403 into the server&apos;s decision and a 202 into a pending run;
        and writes the audit entry. A seed or a script that must skip the checks says <Code>{"{ check: false }"}</Code>,
        and the audit marks the run unchecked.
      </P>
      <Ul>
        <li>
          A double click is one run: while a <Code>block</Code> action runs, the same call joins it and any other is
          refused as unavailable. <Code>switch</Code> aborts the first and <Code>queue</Code> waits.
        </li>
        <li>
          Every run never rejects, <Code>useAction</Code>&apos;s, <Code>useActionDialog</Code>&apos;s,{" "}
          <Code>useBulkAction</Code>&apos;s and <Code>app.as(user).run</Code>: it resolves{" "}
          <Code>{"{ ok: true, value }"}</Code> or <Code>{"{ ok: false, reason, message }"}</Code>, where{" "}
          <Code>reason</Code> is <Code>ActionFailure.denied</Code>, <Code>ActionFailure.pending</Code> (the backend took
          it with a 202), <Code>ActionFailure.invalid</Code> (with its <Code>fields</Code>), one of the action&apos;s
          own <Code>error</Code> keys or <Code>ActionFailure.unexpected</Code>. The hook still has <Code>error</Code>{" "}
          and <Code>errorText</Code> for the sentence beside the button. A <Code>switch</Code> over <Code>reason</Code>{" "}
          whose <Code>default</Code> is <Code>return result satisfies never</Code> stops compiling when the action
          declares an error it doesn&apos;t cover.
        </li>
        <li>
          An action words its outcomes, <Code>{'success: "Project approved."'}</Code> and{" "}
          <Code>{'error: { 409: "No projects left in your plan." }'}</Code>, keyed by HTTP status or the backend&apos;s
          code; either may be a function of the result or error with <Code>{"{ row, input, navigate, run }"}</Code>, or{" "}
          <Code>false</Code> for no notice. The app says where both show and what they say without words of their own,{" "}
          <Code>{"defineApp({ feedback: { success, error } })"}</Code>: a toast by default, the page&apos;s{" "}
          <Code>{"<FeedbackRegion />"}</Code> with <Code>place: FeedbackPlace.page</Code>. A screen reacts with{" "}
          <Code>onSuccess</Code> and <Code>onError</Code>.
        </li>
        <li>
          A failure shows your words for its code or reason, then the server&apos;s sentence wherever it gives one, then
          the catalog&apos;s.
        </li>
        <li>
          <Code>confirm</Code> is the dialog a person sees on a press, and it makes an agent ask its person first.{" "}
          <Code>agent: AgentPolicy.ask</Code> makes only the agent ask, and <Code>agent: AgentPolicy.never</Code> keeps
          it from agents: it leaves their tools, and a run as an agent is refused.
        </li>
      </Ul>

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

      <H2 id="part-hooks">One hook per part</H2>
      <P>
        The blocks copied into an app decide nothing themselves. The row&apos;s menu, the selection bar and a resource
        page&apos;s header call <Code>useRowActions</Code>, <Code>useBulkActions</Code> and{" "}
        <Code>useToolbarActions</Code>, spread each item&apos;s <Code>props</Code> and lay out. The hook holds the
        checks, the words, the confirmation, the run and its toast with Undo, so a fix to any of them reaches the app
        with the package, and a copied file is short enough to change its layout without touching what it decides.
      </P>
      <Pre code={partHooksCode} />
      <Ul>
        <li>
          What the session can&apos;t do now is listed off with its <Code>reason</Code>; what doesn&apos;t apply, like
          an edit on a read-only service, isn&apos;t listed.
        </li>
        <li>
          An action that confirms or takes input becomes <Code>opened</Code>, for the dialog; delete is{" "}
          <Code>removal</Code>, the confirmation&apos;s words and <Code>confirm()</Code>.
        </li>
        <li>
          <Code>useActionDialog</Code> and <Code>useActionForm</Code> give <Code>props</Code> for the button that opens
          the dialog and the one that submits the form.
        </li>
        <li>
          One screen changes how its actions behave with <Code>confirm</Code>, <Code>success</Code>, <Code>undo</Code>{" "}
          and <Code>optimistic</Code>, keyed by the action&apos;s id or <Code>remove</Code>:{" "}
          <Code>{'confirm={{ "orders.archive": false }}'}</Code> runs it on a press. The blocks take them as props and
          pass them to their hooks; an agent&apos;s step still asks its person.
        </li>
      </Ul>

      <H2 id="agents-and-approvals">Agents, approvals and the audit log</H2>
      <P>
        An agent works for a person: <Code>{"app.as(user, { agent: { id, name, grant } })"}</Code> acts as the
        person&apos;s agent, never allowed more than its person and narrowed by <Code>grant</Code> to read-only or a
        list of actions, and a refusal says the grant is why. An action&apos;s <Code>preview</Code> says what it would
        change, shown in the confirm step and readable by an agent, without committing anything.
      </P>
      <Ul>
        <li>
          A call the backend holds for a person to approve answers 202 with a reason: the run resolves{" "}
          <Code>ActionFailure.pending</Code>, and an agent&apos;s step fails with that sentence. Who approves, and when,
          is the backend&apos;s.
        </li>
        <li>
          <Code>defineAudit</Code> records who did what, the agent and the person it acts for, and how it ended, with
          secrets hidden. The <Code>resource-audit-log</Code> item shows the log with filters and a search.
        </li>
        <li>
          <Code>appTools(me)</Code> gives an agent the app itself as two tools: describe what it may do and run one
          operation, each through the same checks and audit as a person&apos;s press.
        </li>
      </Ul>
    </>
  )
}
