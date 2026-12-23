import { Code, H2, Ol, P, Pre } from "../../docs/prose"
import { validateOk, validateProblems } from "./snippets"

export function ValidateChecks() {
  return (
    <>
      <H2 id="validate">What validate checks</H2>
      <Ol>
        <li>
          <strong>The page is one offline file:</strong> no external script, stylesheet, image, <Code>@import</Code> or{" "}
          <Code>url()</Code> that isn't inlined, and no React development build.
        </li>
        <li>
          <strong>No viewport height units</strong> (<Code>h-screen</Code>, <Code>100dvh</Code>) in the mockup's own
          files (<Code>viewport-unit</Code>); an installed block such as <Code>Shell</Code> may size itself to the
          viewport.
        </li>
        <li>
          <strong>No network:</strong> a <Code>fetch</Code> call, <Code>XMLHttpRequest</Code>, <Code>WebSocket</Code> or{" "}
          <Code>EventSource</Code> in the sources (<Code>no-network</Code>). A <Code>fetch</Code> the check can't follow
          (<Code>fetch?.()</Code>, <Code>window.fetch</Code>, <Code>const get = fetch</Code>) and{" "}
          <Code>navigator.sendBeacon</Code> are warnings.
        </li>
        <li>
          <strong>No bare controls:</strong> a <Code>&lt;button&gt;</Code>, <Code>&lt;input&gt;</Code>,{" "}
          <Code>&lt;select&gt;</Code> or <Code>&lt;textarea&gt;</Code> instead of the project's own part (
          <Code>bare-control</Code>); one made with <Code>createElement("button")</Code> or the JSX runtime is a
          warning.
        </li>
        <li>
          <strong>The project's imports:</strong> an alias, a relative path, <Code>@registry/</Code> or a package the
          project declares (<Code>import-specifier</Code>); UI SDK only from its public subpaths (
          <Code>sdk-subpath</Code>). An <Code>export … from</Code> is checked the same way, as a warning.
        </li>
        <li>
          <strong>Parts:</strong> theme tokens and the Tailwind scale in <Code>parts/</Code>, no raw colours or
          arbitrary sizes (<Code>shadcn/no-raw-colors</Code>, <Code>shadcn/no-arbitrary-values</Code>), and a{" "}
          <Code>{"// sdk-reason:"}</Code> line in a part that uses a UI SDK primitive (<Code>sdk-reason</Code>). A
          palette colour (<Code>bg-red-500</Code>, <Code>text-slate-700</Code>) and another arbitrary value (
          <Code>z-[5]</Code>, <Code>duration-[250ms]</Code>) are warnings, and the same rules run on{" "}
          <Code>screen.tsx</Code> and the mockup's other files as warnings.
        </li>
        <li>
          <strong>Types:</strong> the project's <Code>tsc</Code> (<Code>bun check</Code> from the registry) on the
          mockup with the project's tsconfig, so a prop a component doesn't take fails (<Code>type</Code>). When the
          root <Code>tsconfig.json</Code> only lists <Code>references</Code>, as Vite's template does, it uses the
          referenced config that sets <Code>jsx</Code>.
        </li>
        <li>
          <strong>A server render:</strong> the screen, inside the wrapper, renders without throwing (
          <Code>render</Code>).
        </li>
        <li>
          <strong>What an agent sees</strong> (<Code>agent</Code>): each page opens in a headless Chrome, Chromium or
          Edge at 1280×900 with UI SDK's agent bridge, which reports a control no UI SDK component owns, a component or
          control without an accessible name, and a destructive control outside a <Code>data-agent-confirm</Code>: one
          with <Code>data-variant="destructive"</Code> or a name that starts with Delete, Remove, Discard and the like.
          Such a word later in the name (Bulk delete) or a verb that is only sometimes destructive (Deactivate,
          Overwrite, Unpublish) is a warning. It needs the browser and <Code>@ui-sdk/react</Code>; without either it's a
          warning and the check is skipped, and <Code>--no-agent</Code> skips it.
        </li>
      </Ol>
      <P>
        That is the whole list. <Code>validate</Code> doesn't run axe or measure contrast, doesn't render at a phone
        width or look for overflow, and checks the dark scheme only in a page built with <Code>--scheme dark</Code>.
        Without UI SDK nothing checks accessible names. The source rules are patterns over the code, not a type checker:
        they skip comments, string literals and JSX text, and a <Code>fetch</Code> passed through a function or an
        object can still slip past them. Look at each screenshot, light and dark, before calling a screen done.
      </P>
      <H2 id="strict">Warnings and --strict</H2>
      <P>
        A warning prints on stderr as <Code>warning: file:line:col rule message</Code> and leaves the exit code as it
        is, so a mockup that passed before a 0.5 patch still passes. <Code>--strict</Code> makes every warning a problem
        with exit <Code>1</Code>: the rules above, a screen that renders no markup, a skipped agent check or render, a
        page over 3 MB and a UI SDK primitive that duplicates an installed part. A flag the command doesn't read or a
        second mockup name is exit <Code>2</Code> with it. Agents should always run <Code>validate --strict</Code>; a
        future minor release makes it the default. <Code>validate --json</Code> prints the problems, warnings included,
        each with its <Code>severity</Code>.
      </P>
      <P>
        Each problem is one line, <Code>file:line:col rule message</Code>, so an agent can fix it without opening the
        page. After the problems, five lines summarize what the screen needs: the items to install, the parts it
        proposes, the UI SDK primitives it used, the gaps and how many screenshots sit beside its pages. Both runs below
        are real, on the Team screen above in the quickstart's app:
      </P>
      <Pre code={validateOk} language="plaintext" title="A screen that passes" />
      <Pre code={validateProblems} language="plaintext" title="A copy with four problems" />
      <P>
        Never read <Code>out.html</Code> itself: it is hundreds of kilobytes of inlined JavaScript and CSS. Open it in a
        browser or the host's preview.
      </P>
    </>
  )
}
