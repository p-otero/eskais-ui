import { errorCodesCode, restBackendCode, springBackendCode, springHandlerCode } from "./backends-samples"
import { Code, DocTable, H2, H3, P, Pre } from "../../docs/prose"

export function AppSdkBackends() {
  return (
    <>
      <H2 id="real-backends">Real backends</H2>
      <P>
        A backend has its own error bodies, its own way to check versions and sometimes a list that lives apart from the
        writes. The service options say which, so nobody writes an <Code>api.ts</Code> that maps them by hand. Pick a
        row from the backend&apos;s contract:
      </P>
      <DocTable
        label="Service options for a real backend"
        head={["The backend", "Service", "errorFormat", "version", "paths"]}
        rows={[
          [
            <>
              Plain REST: <Code key="b">{"{ message, code }"}</Code>, a 422 with field errors
            </>,
            <Code key="s">restService</Code>,
            <Code key="e">ErrorFormat.rest</Code>,
            <>
              <Code key="v">bodyVersion()</Code>: a 409 <Code key="c">version_conflict</Code> carries the record
            </>,
            "Only an operation that isn't at the base",
          ],
          [
            "Plain REST that checks If-Match",
            <Code key="s">restService</Code>,
            <Code key="e">ErrorFormat.rest</Code>,
            <>
              <Code key="v">ifMatchVersion()</Code>: a 412, then the form reads the record again
            </>,
            "As above",
          ],
          [
            "Spring Data REST",
            <Code key="s">springService</Code>,
            <Code key="e">ErrorFormat.spring</Code>,
            <Code key="v">ifMatchVersion()</Code>,
            <>
              <Code key="p">list</Code> at <Code key="u">/search/…</Code> when it filters there
            </>,
          ],
          [
            <>
              Your own Next.js route (<Code key="r">resourceHandler</Code>)
            </>,
            <Code key="s">restService</Code>,
            "The default",
            <>
              The resource&apos;s <Code key="c">concurrency</Code>
            </>,
            "None",
          ],
        ]}
      />
      <Pre code={restBackendCode} />
      <Pre code={springBackendCode} />
      <P>
        Either way a stale save reaches <Code>ResourceForm</Code> as an <Code>EditConflict</Code> and opens the same
        conflict dialog. A 428, a write sent without its version, is a <Code>conflict</Code> with the code{" "}
        <Code>precondition_required</Code>, never an edit conflict. With <Code>paths</Code> one service reads the list
        from a search endpoint and writes to the collection: <Code>list</Code>, <Code>count</Code>, <Code>create</Code>,{" "}
        <Code>get</Code>, <Code>update</Code> and <Code>remove</Code>, an item path being a base or a function of the
        id.
      </P>
      <H3 id="real-backends-codes">Codes and nested fields</H3>
      <P>
        The presets put a nested error on the form&apos;s own field: <Code>lines[2].quantity</Code> lands on line
        2&apos;s quantity. A backend&apos;s <Code>code</Code> (<Code>required</Code>, <Code>unknown_email</Code>) is
        worded in the catalog under <Code>errors.codes</Code>, with the field&apos;s label as <Code>{"{field}"}</Code>;
        the server&apos;s own message shows when the catalog has none. The default format stays as it was.
      </P>
      <Pre code={errorCodesCode} />
      <Pre code={springHandlerCode} />
    </>
  )
}
