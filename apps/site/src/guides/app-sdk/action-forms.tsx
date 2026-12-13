import { actionFormCode, conflictAlertCode, fieldCodesCode, formWordsCode } from "./action-forms-samples"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

export function AppSdkActionForms() {
  return (
    <>
      <H2 id="action-forms">Forms bound to actions</H2>
      <P>
        Inviting a member, replying to a ticket, receiving stock or cancelling with a reason isn&apos;t a create or an
        update: it&apos;s a <Code>defineAction</Code> with an <Code>input</Code> schema. The{" "}
        <Code>resource-action-form</Code> block is its form, so no screen keeps its own busy flag, error map and success
        message.
      </P>
      <Ul>
        <li>The input schema&apos;s fields, checked before the action runs.</li>
        <li>
          The server&apos;s field errors on their fields, worded by code with their values; anything else in the
          form&apos;s root error.
        </li>
        <li>
          A partial answer (a 409 <Code>series_conflict</Code>, a bulk result with failures) keeps it open with its
          message and a retry.
        </li>
        <li>The action&apos;s success sentence, and the defaults back for the next one.</li>
        <li>
          A refused action shows why and keeps the submit off; agents <Code>submit(values)</Code> and{" "}
          <Code>retry()</Code> through its group and are told each field&apos;s error.
        </li>
      </Ul>
      <Pre code={actionFormCode} />
      <P>
        <Code>ResourceActionButton</Code> opens <Code>ActionFormDialog</Code> for an action with <Code>input</Code>.{" "}
        <Code>useActionForm(action, target)</Code> from <Code>@eskais/app-sdk/react</Code> is the same without the
        markup: <Code>submit(values)</Code> never rejects and says what happened (<Code>FormOutcome.done</Code>,{" "}
        <Code>partial</Code> or <Code>failed</Code>).
      </P>

      <H3 id="field-error-codes">Field errors with values</H3>
      <P>
        A field error can carry the values its message needs, in <Code>params</Code> (or <Code>meta</Code>):{" "}
        <Code>{'{ code: "min_length", params: { min: 8 } }'}</Code>. The catalog words the code with them and the
        field&apos;s label, under <Code>errors.codes</Code>, or under the resource for one field:{" "}
        <Code>resources.&lt;key&gt;.errors.&lt;field&gt;.&lt;code&gt;</Code>, which <Code>ResourceForm</Code> and{" "}
        <Code>ActionForm</Code> read first.
      </P>
      <Pre code={fieldCodesCode} />

      <H3 id="form-words">The submit button and the sentence after a save</H3>
      <P>
        &quot;Create project&quot;, &quot;Save changes&quot;, &quot;Invite sent to gus@example.com&quot;: a
        resource&apos;s <Code>submit</Code> and <Code>success</Code> in the catalog, by stage, word{" "}
        <Code>ResourceForm</Code>&apos;s button and toast. <Code>resource.submitLabel(stage)</Code> and{" "}
        <Code>resource.successText(stage, row)</Code> read them for your own screens.
      </P>
      <Pre code={formWordsCode} />

      <H3 id="conflict-alert">Changed by someone else</H3>
      <P>
        When a screen should only say that the record changed, <Code>ConflictMode.alert</Code> shows one alert instead
        of the field-by-field dialog: Reload drops the edit and shows the server&apos;s record, and Save anyway sends
        the edit again over the newer version (agents need a person&apos;s approval for it).{" "}
        <Code>useEditConflict</Code> gives the same to a write that isn&apos;t a form, and settings with a{" "}
        <Code>version</Code> get it in <Code>NavSettings</Code>.
      </P>
      <Pre code={conflictAlertCode} />

      <H3 id="read-only-record">A role that can&apos;t edit</H3>
      <P>
        An edit the session may not make shows the reason and <Code>ResourceRecord</Code>, the record&apos;s values as
        its columns format them, instead of a disabled form: the same edit route serves both roles.{" "}
        <Code>refused=&quot;form&quot;</Code> keeps the form with its fields off, and{" "}
        <Code>{"<ResourceRecord resource={products} row={product} />"}</Code> shows a record read-only anywhere.
      </P>
    </>
  )
}
