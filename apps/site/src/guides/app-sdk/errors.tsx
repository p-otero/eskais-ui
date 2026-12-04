import { actionDialog, dialogsCode, errorsPolicy, idempotency, reauth } from "./behaviour-samples"
import { dialogExamples, errorExamples } from "./examples/actions"
import { Gallery } from "./gallery"
import { Code, H2, H3, P, Pre } from "../../docs/prose"

export function AppSdkErrors() {
  return (
    <>
      <H2 id="errors">Errors, retries and feedback</H2>
      <P>
        <Code>defineErrors</Code> classifies every failure by a stable reason (<Code>network</Code>,{" "}
        <Code>timeout</Code>, <Code>unauthorized</Code>, <Code>session-expired</Code>, <Code>forbidden</Code>,{" "}
        <Code>not-found</Code>, <Code>conflict</Code>, <Code>edit-conflict</Code>, <Code>validation</Code>,{" "}
        <Code>rate-limited</Code>, <Code>server</Code>, <Code>unknown</Code>), never by its message. Each reason has a
        message in the catalog (<Code>errors.&lt;reason&gt;</Code>) and a place to show it: a toast, inline, a dialog or
        nowhere. Adapters read a transport&apos;s own errors, and <Code>codes</Code> word the backend&apos;s slugs.
      </P>
      <Pre code={errorsPolicy} />
      <Gallery id="errors-examples" title="Error policy examples" examples={errorExamples} />
      <H3 id="errors-reauth">An expired session</H3>
      <P>
        The handler is yours, so it fits Better Auth, Firebase Auth or anything else: a re-login, an MFA step.
        Concurrent calls share one sign-in, and each runs again once after it.
      </P>
      <Pre code={reauth} />
      <H3 id="errors-retries">Retries and idempotency</H3>
      <P>
        Queries retry with backoff on <Code>network</Code>, <Code>timeout</Code>, <Code>rate-limited</Code> and a
        retryable <Code>server</Code> error, and every wait stops when the call&apos;s signal aborts. A write never
        retries unless it&apos;s <Code>Idempotency.idempotent</Code> or <Code>Idempotency.key</Code>, which sends one{" "}
        <Code>idempotencyKey</Code> in the <Code>CallContext</Code>, the same on every retry of the submit and on the
        next submit of the same input after a failure. <Code>restService</Code> sends it as <Code>Idempotency-Key</Code>
        .
      </P>
      <Pre code={idempotency} />
      <H3 id="errors-dialogs">Actions in a dialog</H3>
      <P>
        <Code>useAction</Code> tracks <Code>status</Code> (idle, pending, success, error) and gives a second press the
        running promise. <Code>useActionDialog</Code> adds the open state, keeps the error inside the dialog, closes on
        success (<Code>closeOnSuccess</Code>) and refreshes what the action <Code>invalidates</Code>.
      </P>
      <Pre code={actionDialog} />
      <H2 id="dialogs">Dialogs</H2>
      <P>
        <Code>useDialogs</Code> gives promise-based <Code>confirm</Code>, <Code>alert</Code> and <Code>prompt</Code>,
        drawn by <Code>NavDialogs</Code> with alert dialog parts in the <Code>DataLayer</Code>&apos;s language.{" "}
        <Code>confirm</Code> resolves true or false (Cancel and Escape are false), <Code>prompt</Code> the text or{" "}
        <Code>null</Code>. One shows at a time and the rest wait in order; one opened over another modal stacks on it. A
        destructive confirm&apos;s button carries <Code>data-agent-confirm</Code>, so an agent shows a person before
        pressing it. It works in any client component, Next.js included.
      </P>
      <Pre code={dialogsCode} />
      <Gallery id="dialogs-examples" title="Dialog examples" examples={dialogExamples} />
    </>
  )
}
