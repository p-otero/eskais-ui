import { measuredOn, patternCosts } from "../../../../packages/app-sdk/src/cli/adopt-costs.ts"
import { adoptPieces, AdoptPattern } from "../../../../packages/app-sdk/src/cli/adopt-patterns.ts"
import { AppSdkDemoLink } from "./app-sdk/areas"
import { Article, Code, DocTable, DocTitle, H2, P, Pre, Ul } from "../docs/prose"

const adoptCode = `npx app-sdk adopt
npx app-sdk adopt src --json`

const sign = (value: number) => (value > 0 ? "+" : value < 0 ? "−" : "±")
const lines = (value: number) => `${sign(value)}${String(Math.abs(value))}`
const kb = (bytes: number) => `${sign(bytes)}${(Math.abs(bytes) / 1024).toFixed(1)} KB`

const measured = Object.values(AdoptPattern).flatMap((pattern) => {
  const cost = patternCosts[pattern]
  return cost === undefined || pattern === AdoptPattern.dataLayer ? [] : [{ pattern, cost }]
})

const floor = patternCosts[AdoptPattern.dataLayer]

function CostTable() {
  return (
    <DocTable
      label="What each pattern cost in the benchmark"
      head={["Pattern", "Replaced by", "Lines", "Page gzip", "DOM tests moved", "Verdict"]}
      rows={measured.map(({ pattern, cost }) => [
        <Code key="pattern">{pattern}</Code>,
        adoptPieces[pattern],
        lines(cost.lines),
        kb(cost.gzip),
        cost.testsMoved.toFixed(1),
        cost.lines < 0 || cost.gzip <= 0 ? "pays off" : "doesn't pay off yet",
      ])}
    />
  )
}

export default function AppSdkAdoptGuide() {
  return (
    <Article>
      <DocTitle
        eyebrow="App SDK"
        title="Adopting it in an app that works"
        description="What App SDK can replace in an app on fetch, TanStack Query or its own backend, what each step costs, and which tests leave the browser."
      />
      <AppSdkDemoLink />
      <H2 id="adopt">Ask the project first</H2>
      <P>
        An app that already works moves onto App SDK one piece at a time, and its behaviour tests stay as they are: they
        say what a step may not change. <Code>app-sdk adopt</Code> reads the project&apos;s own code (never tests,
        server folders or route handlers) and lists, for each pattern it finds, the places, the piece that replaces it
        and what that replacement cost when App SDK&apos;s adoption benchmark moved real-shaped apps step by step. It
        never edits a file.
      </P>
      <Pre code={adoptCode} language="sh" />
      <H2 id="costs">What each step cost</H2>
      <P>
        Measured on <Code>@eskais/app-sdk</Code> {measuredOn}: lines of the app&apos;s own code, page bytes gzipped, and
        the DOM tests that could move to <Code>createAppTest</Code> once the logic lived in App SDK. The{" "}
        <Code>DataLayer</Code> comes first, once
        {floor === undefined ? "" : `: ${lines(floor.lines)} lines and ${kb(floor.gzip)}`}. A step pays off when it
        removes more lines than it adds or costs no bytes; one that doesn&apos;t is worth doing for what the piece
        brings (the session&apos;s scope, permissions, refresh, agents), not for its own sake.
      </P>
      <CostTable />
      <H2 id="findings">What the benchmark found</H2>
      <Ul>
        <li>
          The data layer alone doesn&apos;t pay off: move a whole screen in the same piece of work. The list with its
          filters and page in the URL is where an app on <Code>fetch</Code> loses most of its code.
        </li>
        <li>
          An app on TanStack Query already has the cache: swapping its hooks adds lines until a bulk action or a block
          replaces hand-written UI.
        </li>
        <li>
          A view writes the URL&apos;s parameters in its own order, and a created record shows where the list sorts it.
          Those are the tests a migration changes on purpose.
        </li>
        <li>
          The server&apos;s own sentence shows by default wherever it gives one, after the app&apos;s words for its
          code; <Code>defineErrors(&#123; messageSource: ErrorMessage.catalog &#125;)</Code> never shows it.
        </li>
      </Ul>
      <H2 id="tests">Tests that leave the browser</H2>
      <P>
        Keep every DOM test as the behaviour each step must keep. Once a step puts logic in App SDK, write its twin with{" "}
        <Code>createAppTest(app)</Code> from <Code>@eskais/app-sdk/testing</Code>, in Node, under the same title:
        filters and pages of a list over a view, an action&apos;s refusal and its reason, the server&apos;s field
        errors, a bulk action, a polled count. The DOM test can then go, or stay for what is visual. In the benchmark,
        from a third to all of each app&apos;s DOM tests found a twin, each running in milliseconds.
      </P>
    </Article>
  )
}
