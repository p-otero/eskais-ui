import { A, Code, H2, H3, P, Pre, Ul } from "../../docs/prose"
import { shadcn } from "../../release"
import { checkoutCommands, installCommands, sourceCommands } from "./snippets"

export function Install() {
  return (
    <>
      <H2 id="install">Install</H2>
      <P>
        The CLI is the npm package <A href="https://www.npmjs.com/package/@eskais/mockup">@eskais/mockup</A>. It works
        in any shadcn project: React, Tailwind CSS v4, TypeScript and a <Code>components.json</Code>, with or without
        Eskais UI. It runs on Node 22.12 or newer, and its one dependency is Rolldown, a prebuilt bundler of about 9 MB.
        It reads the project's <Code>components.json</Code>, stylesheet and tsconfig aliases from the current folder or
        the nearest one above it, and builds with the project's own Tailwind, React and TypeScript.
      </P>
      <Pre code={installCommands} language="bash" />
      <P>
        Its version is the Eskais UI release it came from. Install it before running <Code>npx eskais-mockup</Code>: the
        command is the package's bin, and the unscoped <Code>eskais-mockup</Code> on npm is a placeholder of ours, so
        before the install npx would only fetch it and print how to install <Code>@eskais/mockup</Code>. Packages must
        be in <Code>node_modules</Code>, so Yarn needs <Code>nodeLinker: node-modules</Code> or <Code>pnpm</Code>.
      </P>
      <H3 id="install-projects">In any shadcn project</H3>
      <Ul>
        <li>
          <strong>Vite, Next.js and monorepos</strong> are tested with npm and pnpm on Linux and Windows in CI, and by
          hand with Yarn and Bun: tsconfig <Code>paths</Code>, package.json <Code>imports</Code>, a root tsconfig that
          only lists references, and a <Code>components.json</Code> whose components and stylesheet are in another
          package.
        </li>
        <li>
          <strong>Components</strong> can be on Radix, Base UI or UI SDK. Without UI SDK, <Code>inspect --sdk</Code>{" "}
          says so, and its rules (<Code>sdk-subpath</Code>, <Code>sdk-reason</Code>) never apply.
        </li>
        <li>
          <strong>Registries</strong> are the ones in <Code>components.json</Code>, then shadcn/ui's own (see{" "}
          <A to="/docs/mockups#level-2">level 2</A>).
        </li>
        <li>
          <strong>TypeScript</strong> must be installed in the project: <Code>validate</Code> type-checks the mockup
          with it. With TypeScript 7, a tsconfig that still sets <Code>baseUrl</Code> stops <Code>validate</Code> with
          exit 2 and the file to fix, since TypeScript 7 removed the option; delete it and keep <Code>paths</Code>.
        </li>
        <li>
          <strong>Not covered:</strong> Tailwind v3, Yarn Plug'n'Play, JavaScript projects without a{" "}
          <Code>tsconfig.json</Code>, and what a framework adds in its own build: fonts from <Code>next/font</Code>,
          server components that fetch, <Code>import.meta.env</Code> and CSS imported from a component (CSS Modules
          included), which the page leaves out.
        </li>
      </Ul>
      <H3 id="install-registry">From the registry, with Bun</H3>
      <P>
        An Eskais UI project can copy the source instead of installing a package. The <Code>eskais-mockup-cli</Code>{" "}
        item puts it in <Code>.agents/tools/eskais-mockup</Code>, with no npm dependencies, and Bun 1.4 or newer runs
        it. It's the same code; write <Code>bun .agents/tools/eskais-mockup/cli.ts</Code> wherever this page says{" "}
        <Code>npx eskais-mockup</Code>.
      </P>
      <Pre code={sourceCommands} language="bash" />
      <P>
        Update it with the registry, like a component:{" "}
        <Code>npx {shadcn} add @eskais/eskais-mockup-cli --overwrite</Code>. The folder starts with a dot, so
        TypeScript's <Code>include</Code> globs leave it out of the app's type-check and build; a linter that walks
        every file still reads it, and it passes Vite's ESLint config and <Code>lint-rules</Code>. It needs a TypeScript
        project (<Code>tsx: true</Code> in <Code>components.json</Code>): in a JavaScript one shadcn renames the files
        to <Code>.js</Code>, and Bun can't run them.
      </P>
      <H3 id="install-checkout">From a checkout</H3>
      <P>
        Working on eskais-ui itself, run the same source from the repository's <Code>packages/mockup/src</Code>, with
        Bun.
      </P>
      <Pre code={checkoutCommands} language="bash" />
    </>
  )
}
