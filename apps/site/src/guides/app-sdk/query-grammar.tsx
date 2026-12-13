import { queryGrammarExamples } from "./examples/query"
import { Gallery } from "./gallery"
import { queryGrammarCode, tableGrammarCode, urlStateParamsCode } from "./query-grammar-samples"
import { Code, H2, H3, P, Pre } from "../../docs/prose"

export function AppSdkQueryGrammar() {
  return (
    <>
      <H2 id="query-grammar">Matching a backend&apos;s URL grammar</H2>
      <P>
        A list&apos;s query goes two ways: the address bar, which a spec fixes, and the backend&apos;s request, which a
        contract fixes. <Code>defineQueryCodec</Code> declares each one: a param&apos;s name and value (
        <Code>assignee</Code> in the URL, <Code>assigneeId</Code> sent; <Code>lowStock=1</Code> read as{" "}
        <Code>true</Code>), the sort syntax and aliases (<Code>-sla</Code> against <Code>slaDueAt,desc</Code>), and the
        page&apos;s params and first number. The view takes the URL&apos;s as <Code>codec</Code>; the service and the
        route take the backend&apos;s as <Code>query</Code>. In between, the state stays the app&apos;s own, with pages
        from 1.
      </P>
      <Pre code={queryGrammarCode} />
      <P>
        Three presets start the grammar: <Code>QueryPreset.app</Code>, App SDK&apos;s own and the default, so nothing
        changes without a codec; <Code>QueryPreset.rest</Code>, with <Code>sort=name,asc</Code> repeated and pages from
        1; and <Code>QueryPreset.spring</Code>, the same with pages from 0. <Code>flagParam</Code>,{" "}
        <Code>listParam</Code> and <Code>tokenParam</Code> cover flags, comma lists and tokens like <Code>none</Code>.
      </P>
      <H3 id="query-grammar-state">URL state that isn&apos;t a list</H3>
      <P>
        <Code>useUrlState</Code> and <Code>defineUrlState</Code> take the same param codecs by field, for a date, a kind
        or a flag the schema still validates.
      </P>
      <Pre code={urlStateParamsCode} />
      <H3 id="query-grammar-table">The registry&apos;s tables</H3>
      <P>
        <Code>ServerDataTable</Code> and its filter search, chips and panel take a grammar of the same shape, through{" "}
        <Code>createUrlCodec</Code>&apos;s <Code>grammar</Code>.
      </P>
      <Pre code={tableGrammarCode} />
      <Gallery id="query-grammar-examples" title="One example per preset" examples={queryGrammarExamples} />
    </>
  )
}
