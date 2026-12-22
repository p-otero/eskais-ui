import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

import { A, Article, Code, DocTitle, H2, H3, Ol, P, Pre, Ul } from "../docs/prose"
import { docTerms } from "../content/doc-terms"
import { lucideFloor, registryUrl, releaseTag, shadcn, shadcnVersion, skillsCliVersion } from "../release"

const componentsJson = `{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "tsx": true,
  "tailwind": { "css": "src/index.css", "baseColor": "neutral", "cssVariables": true },
  "aliases": {
    "components": "@/components",
    "ui": "@/components/ui",
    "utils": "@/lib/utils",
    "lib": "@/lib",
    "hooks": "@/hooks"
  },
  "registries": {
    "@eskais": "${registryUrl}"
  }
}`

const tsconfig = `{
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }],
  "compilerOptions": {
    "paths": { "@/*": ["./src/*"] }
  }
}`

const subpathImports = `{
  "imports": {
    "#components/*": "./src/components/*",
    "#ui/*": "./src/components/ui/*",
    "#lib/*": "./src/lib/*",
    "#hooks/*": "./src/hooks/*"
  }
}`

const flatImports = `{
  "imports": {
    "#components/*": "./src/components/*",
    "#ui/*": "./src/components/*",
    "#lib/*": "./src/lib/*",
    "#hooks/*": "./src/hooks/*"
  }
}`

const stylesheet = `@layer ui-sdk;
@import "tailwindcss";
/* shadcn adds the theme's tokens, base rules and @custom-variant dark below. */`

const serveRegistry = `npx serve public/r -l 4173
# or, with Node alone:
node -e "require('http').createServer((q, s) => require('fs').createReadStream('public/r' + new URL(q.url, 'http://x').pathname).on('error', () => s.writeHead(404).end()).pipe(s)).listen(4173)"`

const localComponentsJson = `{
  "registries": {
    "@eskais": "http://localhost:4173/{name}.json"
  }
}`

export default function Installation() {
  return (
    <Article>
      <DocTitle
        eyebrow="Get started"
        title="Installation"
        description="Eskais UI is a shadcn registry: components arrive in your project as source you own, with their UI SDK, Tailwind and token dependencies."
      />

      <H2 id="terms">Words these docs use</H2>
      <Ul>
        {docTerms.map((term) => (
          <li key={term.word}>
            <strong>{term.word}</strong>: {term.meaning} See <A to={term.guide}>{term.link}</A>.
          </li>
        ))}
      </Ul>

      <H2 id="requirements">Requirements</H2>
      <Ul>
        <li>React 19 and React DOM 19 or newer.</li>
        <li>Tailwind CSS v4.</li>
        <li>
          A <Code>components.json</Code> from <Code>npx {shadcn} init -b base -p nova</Code> (the flags skip its
          questions). Registry code runs in the browser and in any Node project, with npm, pnpm or Bun: it imports
          nothing from Bun or Node.
        </li>
        <li>
          Node 22.12 or newer for shadcn and the mockup CLI, 22.18 or newer for <Code>@eskais/app-sdk</Code>, which the
          App SDK items install.
        </li>
        <li>
          <Code>lucide-react</Code> {lucideFloor} or newer, the oldest release with every icon the items import. They
          list it without a version, so they use the one your project already has; a new project gets the newest.
        </li>
      </Ul>
      <H3 id="exact-pins">Exact pins</H3>
      <P>
        Before anything else, tell the package manager to save exact versions. Each item pins its npm dependencies;
        without this, npm saves them as <Code>^</Code> ranges, also over an exact pin the project already had, and pnpm
        and Bun save <Code>lucide-react</Code>, which items list without a version, as a range. A later UI SDK beta can
        break, so keep them exact:
      </P>
      <Ul>
        <li>
          npm: <Code>save-exact=true</Code> in <Code>.npmrc</Code>;
        </li>
        <li>
          pnpm: <Code>saveExact: true</Code> in <Code>pnpm-workspace.yaml</Code> (pnpm 12 ignores the{" "}
          <Code>.npmrc</Code> line);
        </li>
        <li>
          Bun: <Code>exact = true</Code> under <Code>[install]</Code> in <Code>bunfig.toml</Code>, or the{" "}
          <Code>.npmrc</Code> line.
        </li>
      </Ul>
      <P>
        Checked with shadcn 4.23, npm 11, pnpm 12 and Bun 1.4. If you added items before setting it, set the UI SDK
        packages in <Code>package.json</Code> back to their exact version and install again.
      </P>

      <H3 id="ui-sdk-beta">While UI SDK is in beta</H3>
      <Ul>
        <li>
          pnpm 11+ refuses packages younger than <Code>minimumReleaseAge</Code>, and so does Bun when{" "}
          <Code>bunfig.toml</Code> sets one. Every other dependency the registry pins is at least 7 days old, but UI
          SDK's first release is from 2026-11-12: until its pinned beta is old enough, add <Code>@ui-sdk/core</Code> and{" "}
          <Code>@ui-sdk/react</Code> to <Code>minimumReleaseAgeExclude</Code> in <Code>pnpm-workspace.yaml</Code> or to{" "}
          <Code>minimumReleaseAgeExcludes</Code> under <Code>[install]</Code> in <Code>bunfig.toml</Code>.
        </li>
        <li>
          Eskais UI's own packages, <Code>@eskais/mockup</Code> and <Code>@eskais/app-sdk</Code> (which every App SDK
          block pins), are published with provenance on release day, so a hold stops both, one after the other. Exclude
          them together: <Code>"@eskais/*"</Code> in <Code>minimumReleaseAgeExclude</Code> (pnpm takes a pattern), or
          both names in <Code>minimumReleaseAgeExcludes</Code> (Bun).
        </li>
      </Ul>

      <H2 id="registry">1. Add the registry</H2>
      <P>
        Add <Code>@eskais</Code> to <Code>registries</Code> once. The URL pins the latest release through{" "}
        <Code>refs/tags/</Code>, so a branch with the same name can never stand in for the tag; change the tag to
        upgrade, or use <Code>main</Code> for unreleased changes.
      </P>
      <Pre code={componentsJson} language="json" title="components.json" />

      <H2 id="aliases">2. Make the aliases resolve</H2>
      <P>
        shadcn writes <Code>registry:ui</Code> files to <Code>aliases.ui</Code> and <Code>registry:lib</Code> files to{" "}
        <Code>aliases.lib</Code>, and rewrites the registry's <Code>@/components/ui</Code>, <Code>@/lib</Code> and{" "}
        <Code>@/lib/utils</Code> imports to yours, so any prefix works (<Code>~/components/ui</Code>, <Code>#ui</Code>
        …). Set all four: <Code>components</Code>, <Code>ui</Code>, <Code>utils</Code> and <Code>lib</Code>.
      </P>
      <Alert tone="warning">
        <AlertTitle>Put the paths in the root tsconfig.json</AlertTitle>
        <AlertDescription>
          shadcn reads only the root tsconfig.json: it ignores tsconfig.app.json and references, and writes into a
          literal @/ folder when an alias doesn't resolve. Vite's template keeps its paths in tsconfig.app.json, so copy
          them up.
        </AlertDescription>
      </Alert>
      <Pre code={tsconfig} language="json" title="tsconfig.json" />
      <P>
        Leave <Code>baseUrl</Code> out: TypeScript 7 removed it (TS5102), and since TypeScript 4.1 <Code>paths</Code>{" "}
        resolve from the tsconfig's own folder without it. Remove it from <Code>tsconfig.app.json</Code> too if a guide
        added it there.
      </P>

      <H3 id="subpath-imports">Subpath imports instead of paths</H3>
      <P>
        Subpath imports in <Code>package.json</Code> work instead of <Code>paths</Code>, with no bundler alias: Node,
        TypeScript and Vite all read them. Set the aliases to <Code>#components</Code>, <Code>#ui</Code>,{" "}
        <Code>#lib/utils</Code>, <Code>#lib</Code> and <Code>#hooks</Code>.
      </P>
      <Pre code={subpathImports} language="json" title="package.json" />
      <P>
        shadcn then writes imports with their extension (<Code>#ui/button.tsx</Code>, <Code>#lib/utils.ts</Code>),
        because Node resolves subpath imports to exact files, so add <Code>"allowImportingTsExtensions": true</Code> to{" "}
        <Code>compilerOptions</Code> (it needs <Code>noEmit</Code>, as in Vite's template) and write your own imports
        the same way: <Code>import {"{ Button }"} from "#ui/button.tsx"</Code>.
      </P>
      <P>
        Keep the extension out of the mapping. <Code>ui</Code> holds <Code>.ts</Code> files next to the{" "}
        <Code>.tsx</Code> ones (<Code>form-context.ts</Code>, every <Code>*-primitive.ts</Code>), so a mapping that
        appends one, like <Code>"#ui/components/*": "./src/components/ui/*.tsx"</Code>, can't reach them: shadcn writes{" "}
        <Code>#ui/components/form-context</Code> with no extension, and it resolves to a <Code>.tsx</Code> file that
        doesn't exist.
      </P>

      <H3 id="flat-layout">A flat layout</H3>
      <P>
        A <Code>ui/</Code> folder isn't required. To keep every component in <Code>src/components</Code>, point both
        aliases at that folder; the aliases stay the same.
      </P>
      <Pre code={flatImports} language="json" title="package.json" />
      <P>
        Between components, shadcn writes imports through the first alias that matches, <Code>components</Code>:{" "}
        <Code>form-actions.tsx</Code> imports <Code>#components/form-context.ts</Code>. Both aliases resolve to the same
        file, so your own code can import either way.
      </P>

      <H2 id="stylesheet">3. Declare the UI SDK layer</H2>
      <P>
        Put <Code>@layer ui-sdk;</Code> first in your global stylesheet, above <Code>@import "tailwindcss"</Code>, so
        your utilities win over UI SDK's behaviour CSS.
      </P>
      <Pre code={stylesheet} language="css" title="src/index.css" />

      <H2 id="add">4. Add components</H2>
      <Pre
        code={`npx ${shadcn} add @eskais/theme @eskais/font-geist @eskais/appearance @eskais/button`}
        language="bash"
      />
      <P>
        Dependencies come along: a component brings the parts it's built from, the theme and utils. The files are yours
        to edit under the MIT licence; keep its notice (the repository's{" "}
        <A href="https://github.com/p-otero/eskais-ui/blob/main/LICENSE">LICENSE</A>) with them if you publish them.
      </P>
      <Ul>
        <li>
          <Code>theme</Code> brings <Code>utils</Code>, whose <Code>cn</Code> knows the theme's utilities. Merge classes
          with it: a plain tailwind-merge drops <Code>text-meta</Code> from{" "}
          <Code>cn("text-meta", "text-muted-foreground")</Code>. If <Code>shadcn init</Code> already wrote{" "}
          <Code>lib/utils.ts</Code>, add with <Code>--overwrite</Code>.
        </li>
        <li>
          <Code>appearance</Code> keeps dark mode, density, radius and palette on <Code>&lt;html&gt;</Code> (step 5).
        </li>
        <li>
          <Code>font-geist</Code> bundles Geist and Geist Mono from npm (no font CDN). Without it the theme falls back
          to the system font. <Code>font-inter</Code> is the alternative.
        </li>
      </Ul>

      <H3 id="running-shadcn">Running shadcn</H3>
      <Ul>
        <li>
          <strong>Runner.</strong> Every command here uses <Code>npx {shadcn}</Code>. With pnpm, run{" "}
          <Code>pnpm dlx {shadcn}</Code>; with Bun, <Code>bunx --bun {shadcn}</Code>. Component pages show all three.
          Commands pin shadcn {shadcnVersion}, the release each Eskais UI release is checked with, so a later shadcn
          can't write the files differently; it will usually work too.
        </li>
        <li>
          <strong>Monorepo.</strong> Run shadcn in the package that holds <Code>components.json</Code>, or point it
          there with <Code>-c &lt;folder&gt;</Code>; the registry, aliases and stylesheet are that package's. The
          install checks cover single-package apps, not a workspace.
        </li>
        <li>
          <strong>Package manager.</strong> shadcn installs dependencies with the manager it finds from your lockfile,
          or from <Code>packageManager</Code> in <Code>package.json</Code>. In a pnpm project without a lockfile yet,
          set <Code>"packageManager": "pnpm@&lt;version&gt;"</Code>, or shadcn falls back to npm.
        </li>
        <li>
          <strong>Windows paths with a dotted folder.</strong> shadcn 4.23.0 on Windows drops everything after a folder
          whose name starts with a dot, so a project under <Code>{"C:\\Users\\me\\.config\\app"}</Code> gets its files
          written to <Code>{"C:\\Users\\me\\"}</Code>. Run shadcn from a path without dotted folders, or map the project
          to a drive letter first: <Code>{"subst X: C:\\Users\\me\\.config\\app"}</Code>, then run it from{" "}
          <Code>{"X:\\"}</Code> (<Code>subst X: /d</Code> removes the mapping).
        </li>
      </Ul>

      <H2 id="appearance">5. Connect the appearance</H2>
      <P>
        Dark mode, density and palettes are attributes on <Code>&lt;html&gt;</Code>. Create the appearance once, apply
        it before the first render, and keep it in sync with <Code>Appearance</Code>. See{" "}
        <A to="/docs/theming">Theming</A>.
      </P>
      <Pre
        title="src/main.tsx"
        code={`import { createRoot } from "react-dom/client"

import { Appearance, createAppearance } from "@/components/ui/appearance"

import { App } from "./app"

const appearance = createAppearance({ colorScheme: "system" })
appearance.apply()

createRoot(document.getElementById("root")!).render(
  <Appearance appearance={appearance}>
    <App />
  </Appearance>,
)`}
      />

      <H2 id="lint">Optional: lint rules</H2>
      <P>
        <Code>npx {shadcn} add @eskais/lint-rules</Code> adds an oxlint config with the <Code>react</Code> and{" "}
        <Code>ui-tailwind</Code> presets of <Code>@p-otero/oxlint-rules</Code> (hook and React Compiler checks, spacing
        role tokens) and the <Code>@shadcn/lint</Code> design-system rules (<Code>no-restyle</Code>,{" "}
        <Code>no-raw-colors</Code>, <Code>no-arbitrary-values</Code>…), plus <Code>eskais/icon-button-needs-label</Code>
        , which flags an icon-only <Code>Button</Code> or <Code>Toggle</Code> without <Code>size="icon"</Code> and an{" "}
        <Code>aria-label</Code>, and <Code>eskais/scroll-area</Code> as a warning, which flags a bare{" "}
        <Code>overflow-auto</Code>, <Code>overflow-y-auto</Code> or <Code>-scroll</Code> class so scrolling content goes
        in a <Code>ScrollArea</Code>, and <Code>eskais/no-inline-icons</Code> as a warning, which flags a hand-drawn{" "}
        <Code>{"<svg>"}</Code> (all three come as <Code>eskais-oxlint-plugin.js</Code> beside the config). Extend it
        from your <Code>.oxlintrc.json</Code>. A project with no oxlint config yet gets one,{" "}
        <Code>{`{ "extends": ["./eskais-ui.oxlintrc.json"], "ignorePatterns": ["eskais-*.js"] }`}</Code>, and a{" "}
        <Code>"lint": "oxlint"</Code> script (<Code>"lint:ui"</Code> beside a lint script that runs another linter): the
        item already adds <Code>oxlint</Code> to the dev dependencies.
      </P>
      <P>
        It also flags theme utilities that don&apos;t exist, which Tailwind drops in silence (
        <Code>eskais/theme-utilities</Code>, an error), and warns on floating elevation on an in-page card (
        <Code>eskais/floating-elevation</Code>), action labels over three words (<Code>eskais/action-label</Code>), a
        primary action that isn&apos;t last (<Code>eskais/action-order</Code>), and layout shifts: transitions on layout
        properties, viewport units, a bolder hover font, skeletons off the line height, images without a size and mount
        gates.
      </P>
      <P>
        The components you install carry <Code>oxlint-disable</Code> comments for this config's rules, each with its
        reason, so lint them with a config that extends <Code>eskais-ui.oxlintrc.json</Code>. Under another config,
        those comments disable rules it doesn't run, and <Code>reportUnusedDisableDirectives</Code> reports each one. In
        a monorepo whose root <Code>.oxlintrc.json</Code> doesn't extend it, either extend it from the root, or add{" "}
        <Code>"**/components/ui/**"</Code> to the root's <Code>ignorePatterns</Code> and lint the app's components with
        a config that extends it.
      </P>
      <P>
        It carries no type-aware rules, which need <Code>oxlint --type-aware</Code> and <Code>oxlint-tsgolint</Code>.
        The components you install pass <Code>typescript/no-unsafe-type-assertion</Code> and{" "}
        <Code>typescript/restrict-template-expressions</Code>, so you can turn both on in a type-aware config and lint
        them with your own code. The few casts they need go through <Code>assumeType</Code>, <Code>keysOf</Code> and{" "}
        <Code>recordOf</Code> from <Code>lib/narrow</Code>, each with its reason.
      </P>

      <H2 id="testing">Optional: test helpers</H2>
      <P>
        <Code>npx {shadcn} add @eskais/test-utils</Code> adds Testing Library queries that skip UI SDK's live regions:{" "}
        <Code>getToast</Code>, <Code>queryToasts</Code>, <Code>queryAlerts</Code>, <Code>ignoreAnnouncer</Code> and{" "}
        <Code>resetAnnouncer</Code> for your test setup.
      </P>

      <H2 id="upgrading">Upgrading</H2>
      <P>
        Change the tag in <Code>components.json</Code>, then add your items again with <Code>--overwrite</Code>.{" "}
        <Code>--overwrite</Code> replaces each file with the release's, your own edits included: commit first and review
        the diff before you keep it. Each release's notes in the changelog list what changed and the files an item no
        longer installs. A version that breaks something has a table of old and new names there, and in the{" "}
        <Code>eskais-ui-skill</Code> and <Code>eskais-app-sdk-skill</Code> items (
        <Code>references/migrating-0.3.md</Code> and <Code>references/migrating-0.5.md</Code>), for an agent to follow.
      </P>

      <H3 id="behaviour-changes-0-2-24">Behaviour changes in 0.2.24</H3>
      <Ul>
        <li>
          The <Code>Shell</Code>'s sidebar spans the full height, with the brand on top and the topbar over the main
          column only. <Code>sidebarPlacement="below-topbar"</Code> restores the topbar across the width.
        </li>
        <li>
          Dialogs show a close button (X) and, on wide screens, a maximize button at their top end. Translate them once
          with <Code>DialogLabelsProvider</Code> around the app, which reaches the dialogs other items render too (the
          Shell's palette, <Code>DocumentQuickOpen</Code>). Turn them off on one dialog with{" "}
          <Code>closeButton={"{false}"}</Code> and <Code>maximizable={"{false}"}</Code>, or on the item that renders it
          (<Code>searchCloseButton</Code> and <Code>searchMaximizable</Code> on the Shell). See{" "}
          <A to="/docs/components/dialog">Dialog</A>.
        </li>
        <li>
          A saved density, radius, theme or colour scheme applies before the first paint only with the{" "}
          <Code>appearance</Code> item's <Code>appearanceScript</Code>: <Code>{"<Appearance>"}</Code> renders it in a
          server-rendered page, and a page that renders in the browser runs it in its <Code>{"<head>"}</Code>.
        </li>
      </Ul>

      <H2 id="unreleased">Test unreleased items</H2>
      <P>
        To try a branch before it is released, serve its built registry and point <Code>@eskais</Code> at it, so every
        item and the <Code>@eskais/*</Code> items it depends on come from the branch. In a checkout of the branch, build
        the registry (<Code>public/r</Code>) and serve that folder over HTTP:
      </P>
      <Pre code={serveRegistry} language="bash" />
      <Pre code={localComponentsJson} language="json" title="components.json" />
      <P>
        Then add as usual: <Code>npx {shadcn} add @eskais/command</Code>. Switch the URL back to the release when you're
        done.
      </P>
      <Ul>
        <li>
          One item can also come from a file, by a relative path:{" "}
          <Code>npx {shadcn} add ../eskais-ui/public/r/command.json</Code>. Its <Code>@eskais/*</Code> dependencies
          still come from the <Code>@eskais</Code> URL in <Code>components.json</Code>, so with the release URL there
          they pull the released versions back over the branch's. Serve the folder to test a set of items together.
        </li>
        <li>
          On Windows, shadcn 4.23 can't read an absolute path: <Code>C:/…/command.json</Code> fails with "unknown
          scheme" and <Code>file:///C:/…/command.json</Code> with "not implemented". Use a relative path or HTTP.
        </li>
      </Ul>

      <H2 id="next">Next steps</H2>
      <Ol>
        <li>
          <A to="/docs/theming">Pick your colours and density</A>.
        </li>
        <li>
          <A to="/docs/agents">Create the agent bridge</A> so agents can operate your UI with approval.
        </li>
        <li>
          <A to="/docs/components">Browse the components</A>.
        </li>
      </Ol>
      <H3 id="ai">Using an AI coding agent?</H3>
      <P>
        Install the skills with Vercel's skills CLI: they teach your agent the conventions on this site, from spacing
        roles to the agent test every interface gets, and land in <Code>.agents/skills</Code>. See{" "}
        <A to="/docs/agent-skills">Agent skills</A> for what each one covers and how to point Claude Code, Codex or
        Cursor at them.
      </P>
      <Pre
        code={`npx skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-ui --skill eskais-app-sdk --skill eskais-perf --skill eskais-mockup -a universal -y`}
        language="bash"
      />
      <P>
        To show a screen before building it, sketch it with <A to="/docs/mockups">Mockups</A>: one offline HTML file
        from your own components, checked by a CLI.
      </P>
    </Article>
  )
}
