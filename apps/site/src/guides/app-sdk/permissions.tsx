import { approvalCode, permissionsCode, permissionsNext } from "./behaviour-samples"
import { permissionExamples } from "./examples/navigation"
import { Gallery } from "./gallery"
import { Code, H2, P, Pre, Ul } from "../../docs/prose"

export function AppSdkPermissions() {
  return (
    <>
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
      <P>
        Ownership is a resource rule over the row: &quot;its owner or an admin can cancel it&quot; compares the
        row&apos;s <Code>userId</Code> with an id in the claims. With a backend that owns the session, the user it reads
        can be the claims, <Code>{"permissions.session({ user, claims: user })"}</Code>, so the rule stays typed and
        every block asks it, rather than a hand-written check passed to <Code>createSession</Code>.
      </P>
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
      <Gallery id="permissions-examples" title="Permission examples" examples={permissionExamples} />
    </>
  )
}
