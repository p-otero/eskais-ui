import { assigneeCode, boardCode, statusBlockCode, valuesCode, workflowCode } from "./workflow-samples"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkWorkflows() {
  return (
    <>
      <H2 id="workflows">Status workflows</H2>
      <P>
        Most records have a status with rules: an order goes from pending to paid to shipped, and is cancelled, with a
        reason, before it ships. <Code>defineWorkflow</Code> declares the states, the transitions and their guards once.
        Each transition is a real action, so its button, its row menu entry, the palette and an agent run it, and refuse
        it with the reason.
      </P>
      <Pre code={workflowCode} />
      <Ul>
        <li>
          A transition runs only from its <Code>from</Code> states and never out of a <Code>final</Code> one; then the
          session&apos;s <Code>requires</Code>, its <Code>when(row, session)</Code> and its capabilities decide. A wrong
          state says so with the states&apos; labels: &ldquo;Mark as shipped needs Paid, and this is Pending.&rdquo;
        </li>
        <li>
          Without <Code>run</Code>, it writes the field with the row&apos;s version, and every list shows the new state
          at once. <Code>input</Code> asks first in a dialog, and a destructive <Code>confirm</Code> needs a
          person&apos;s approval when an agent runs it.
        </li>
        <li>
          <Code>move</Code> takes <Code>{"{ to }"}</Code> and runs whichever allowed transition reaches it. Without{" "}
          <Code>transitions</Code>, any state goes to any other, as on a task board.
        </li>
      </Ul>
      <P>
        The <Code>resource-status</Code> item draws it, and <Code>useWorkflow</Code> gives the same to a screen of your
        own:
      </P>
      <Pre code={statusBlockCode} />
      <P>
        A <Code>Board</Code> from the <Code>board</Code> item moves cards between columns named by the states. Its{" "}
        <Code>accepts</Code> asks <Code>checkMove</Code> and the drop runs <Code>move</Code>; a transition that asks for
        input needs its dialog, so drops suit the ones that don&apos;t.
      </P>
      <Pre code={boardCode} />
    </>
  )
}

export function AppSdkValues() {
  return (
    <>
      <H2 id="values">Enum values</H2>
      <P>
        A status, a kind or a priority needs the same labels, tones and order in a column, a filter, a form, a badge and
        a workflow. <Code>defineValues</Code> declares them once, from the <Code>as const</Code> object its type comes
        from.
      </P>
      <Pre code={valuesCode} />
      <Ul>
        <li>
          A label is the value&apos;s own in <Code>labels</Code>, then <Code>{"<messages>.<value>"}</Code> in the
          catalog, then the value. A column&apos;s <Code>tones</Code> and <Code>valueLabels</Code> still work, and win.
        </li>
        <li>
          <Code>ValueBadge</Code> in the <Code>resource-status</Code> item shows one value as a pill.
        </li>
      </Ul>

      <H2 id="assignee">Assignment</H2>
      <P>
        &ldquo;Assigned to&rdquo; is a user&apos;s id or nobody. <Code>defineAssignee</Code> gives the filter its Me and
        Unassigned, the form its <Code>null</Code>, the cell its &ldquo;Unassigned&rdquo; and the record an
        &ldquo;Assign to me&rdquo; action, with the current user from the session.
      </P>
      <Pre code={assigneeCode} />
      <Ul>
        <li>
          The filter writes <Code>me</Code> and <Code>none</Code>; <Code>param</Code> maps them to a backend&apos;s own
          tokens in a <Code>defineQueryCodec</Code>, and <Code>filterFor</Code> turns them into ids for one that
          doesn&apos;t know them.
        </li>
        <li>The texts are the catalog&apos;s, in English and Spanish.</li>
      </Ul>
    </>
  )
}
