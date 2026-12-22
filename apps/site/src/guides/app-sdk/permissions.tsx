import { canCode, pendingCode, permissionsCode, permissionsNext, rowPermissionsCode } from "./behaviour-samples"
import { permissionExamples } from "./examples/navigation"
import { Gallery } from "./gallery"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkPermissions() {
  return (
    <>
      <H2 id="permissions">Permissions</H2>
      <P>
        The backend decides who may do what, and says it once: <Code>GET /me</Code> answers the person with their{" "}
        <Code>permissions</Code>, a list of names. Declare the names as an <Code>as const</Code> object in{" "}
        <Code>defineApp</Code>&apos;s <Code>permissions</Code>, and a resource, an action, a field, a nav entry or a
        command decides in its <Code>can</Code> with <Code>has</Code>. Nobody writes a role in the frontend. Give the
        app and the user to the <Code>DataLayer</Code>, so every block asks the same <Code>can</Code>: the New button,
        edit and delete, row and bulk actions, nav entries and the routes.
      </P>
      <Pre code={permissionsCode} />
      <Ul>
        <li>
          <Code>can</Code> answers <Code>true</Code>, <Code>false</Code> (refused with the catalog&apos;s &quot;not
          allowed&quot; sentence), <Code>{"{ allowed: false, reason }"}</Code>, or <Code>Hidden</Code>, which leaves the
          control out.
        </li>
        <li>
          A resource&apos;s <Code>can</Code> answers by verb (<Code>list</Code>, <Code>get</Code>, <Code>create</Code>,{" "}
          <Code>update</Code>, <Code>remove</Code>, <Code>restore</Code>, <Code>export</Code>, <Code>import</Code>,{" "}
          <Code>history</Code>), and a verb you leave out is allowed. Each gets the <Code>row</Code> once it&apos;s
          known; an action&apos;s gets its row and input. Both get <Code>has</Code> and the <Code>user</Code>.
        </li>
        <li>
          Registering the names (<Code>Register</Code>) makes <Code>has</Code> take only them, so a misspelt name
          doesn&apos;t compile.
        </li>
      </Ul>
      <P>
        An action keeps its condition on the row in the same <Code>can</Code>. Your own controls ask the same app, and
        so can the server, a test or a script, as anyone: <Code>app.as(user).check(…)</Code> answers a decision, with
        the reason.
      </P>
      <Pre code={canCode} />
      <Ul>
        <li>
          What isn&apos;t allowed doesn&apos;t show (New, edit, delete, a nav entry) or is off with the reason in its
          tooltip (a row or bulk action that one row refuses); an agent&apos;s step fails with it.
        </li>
        <li>
          A screen the person can&apos;t open shows the catalog&apos;s <Code>forbiddenPage</Code> instead:{" "}
          <Code>NavScreen</Code> checks the path&apos;s use (<Code>list</Code>, <Code>create</Code>, <Code>get</Code>,{" "}
          <Code>update</Code>), and <Code>NavGuard</Code> wraps a page of your own by its nav item. On Next.js,{" "}
          <Code>navPage</Code> doesn&apos;t read its data either.
        </li>
        <li>
          A 403 is the server&apos;s decision: the run resolves{" "}
          <Code>{"{ ok: false, reason: ActionFailure.denied }"}</Code> whose decision has the server&apos;s sentence.
        </li>
      </Ul>
      <H2 id="approvals">Approvals</H2>
      <P>
        Who approves what is the backend&apos;s too. A write it takes but holds for someone to decide answers 202 with a{" "}
        <Code>reason</Code>, and the run resolves <Code>ActionFailure.pending</Code> with that sentence.
      </P>
      <Pre code={pendingCode} />
      <P>
        The server decides with the same app: it reads the request&apos;s user once and acts as them, and a server
        component passes the user to the browser as plain JSON, so a hidden button and a refused request agree.
      </P>
      <Pre code={permissionsNext} />
      <H2 id="server-permissions">Answers on each row</H2>
      <P>
        When the answer depends on the record (this order can&apos;t be refunded any more), the server sends it with
        each row, and the action&apos;s or resource&apos;s <Code>can</Code> reads it. The button is off with the reason
        before anyone presses it, and an agent&apos;s step fails with it.
      </P>
      <Pre code={rowPermissionsCode} />
      <Ul>
        <li>
          A run over an id, <Code>{"app.as(user).run(refund, { on: 7 })"}</Code>, reads the row first, so its{" "}
          <Code>can</Code> applies before the write.
        </li>
        <li>A 403 is still the server&apos;s decision, for a row whose answer changed since it was read.</li>
      </Ul>
      <Gallery id="permissions-examples" title="Permission examples" examples={permissionExamples} />
    </>
  )
}
