import {
  actionDialog,
  approvalCode,
  bulkAction,
  dialogsCode,
  errorsPolicy,
  idempotency,
  permissionsCode,
  permissionsNext,
  reauth,
  refreshCode,
} from "./behaviour-samples"
import { Code, H2, H3, P, Pre, Ul } from "../../docs/prose"

export function AppSdkBehaviour() {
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
      <H3 id="errors-bulk">Bulk actions</H3>
      <P>
        A bulk action reports each row: which changed and which didn&apos;t, with their reasons. The failed rows stay
        selected and only they run again.
      </P>
      <Pre code={bulkAction} />
      <H2 id="permissions">Permissions with your own vocabulary</H2>
      <P>
        <Code>definePermissions</Code> takes the operations your app talks about: read and write, or create, edit,
        delete, export and approve, or anything else, as an <Code>as const</Code> object. <Code>uses</Code> says which
        operation each built-in use needs, <Code>rules.roles</Code> grant operations by role and{" "}
        <Code>rules.resources</Code> narrow them for one resource, per row when a rule is a function. A rule may refuse
        with a reason from the catalog. Its <Code>session</Code> is the <Code>DataLayer</Code>&apos;s, so every block
        asks it: the New button, edit and delete, row and bulk actions, nav entries, columns and fields with{" "}
        <Code>requires</Code>, and the routes.
      </P>
      <Pre code={permissionsCode} />
      <P>
        An action <Code>requires</Code> an operation instead of being asked by its id. With the vocabulary registered,{" "}
        <Code>requires</Code> accepts only your operations, on actions, columns and fields alike.
      </P>
      <Pre code={approvalCode} />
      <Ul>
        <li>
          What isn&apos;t allowed doesn&apos;t show (New, edit, delete, a nav entry, a column or a field) or is off with
          the reason in its tooltip (a row or bulk action that one row refuses); an agent&apos;s step fails with it.
        </li>
        <li>
          A screen the session can&apos;t open shows the catalog&apos;s <Code>forbiddenPage</Code> instead:{" "}
          <Code>NavScreen</Code> checks the path&apos;s use (<Code>list</Code>, <Code>create</Code>, <Code>get</Code>,{" "}
          <Code>update</Code>), and <Code>NavGuard</Code> wraps a page of your own by its nav item. On Next.js,{" "}
          <Code>navPage</Code> doesn&apos;t read its data either.
        </li>
      </Ul>
      <P>
        Permissions often come from the server. <Code>nextPermissionSession</Code> reads the claims once per request for
        pages and route handlers, and its <Code>payload</Code> is plain JSON a server component passes down;{" "}
        <Code>usePermissionSession</Code> rebuilds the session in the browser from the same rules, so a hidden button
        and a refused request agree.
      </P>
      <Pre code={permissionsNext} />

      <H2 id="refresh">Keeping lists fresh</H2>
      <P>
        A resource&apos;s <Code>refresh</Code> says when its lists and records reload on their own: on focus, on
        reconnect, every so many milliseconds while shown, and how long data stays fresh. A list can change it for
        itself. When a reload in the background finds rows the table didn&apos;t show, the table doesn&apos;t move:
        those rows wait behind a &quot;3 new rows&quot; button, worded by the catalog&apos;s <Code>newRows</Code>, and
        pressing it puts them in. Rows that changed update in place, and the selection and the scroll stay. A reload
        after a change made in this browser shows every row at once.
      </P>
      <Pre code={refreshCode} />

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
    </>
  )
}
