import { A, Code, DocTable, H2, P } from "../docs/prose"

export function WhichDataLayer() {
  return (
    <>
      <H2 id="which-data-layer">Which data layer?</H2>
      <P>
        Eskais UI has two, one on top of the other. Choose once, in the first piece of work that touches data, and build
        every later screen on that choice.
      </P>
      <DocTable
        label="App SDK or server-data"
        head={["You are building", "Use", "Declare a record with"]}
        rows={[
          [
            "Screens over data in an app: lists with filters against an API, records, forms, CRUD, an admin or back office, permissions, sign-in against a backend",
            <A key="use" to="/docs/app-sdk">
              App SDK
            </A>,
            <Code key="define">defineResource(&quot;orders&quot;, &#123; fields, service &#125;)</Code>,
          ],
          [
            "One table, list or combobox over a custom source, with no app around it",
            <A key="use" to="/docs/server-data">
              server-data
            </A>,
            <Code key="define">defineServerResource(&#123; key, fetch &#125;)</Code>,
          ],
        ]}
      />
      <P>
        App SDK sits on server-data: <Code>ResourceTable</Code> is a <Code>ServerDataTable</Code>, and both share one
        query cache. Don&apos;t mix them for the same resource: a hand-written <Code>useServerQuery</Code> beside a
        resource misses its session scope, permissions, error policy and refreshes. Adding App SDK to an app that
        started without it is one install and is safe at any point.
      </P>
    </>
  )
}
