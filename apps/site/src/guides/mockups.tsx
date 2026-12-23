import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

import { A, Article, Code, DocTable, DocTitle, H2, H3, Ol, P, Pre, Ul } from "../docs/prose"
import { releaseTag, skillsCliVersion } from "../release"
import {
  agentPrompt,
  galleryOutput,
  helloOutput,
  helloScreen,
  inspectRegistry,
  inspectSdk,
  layout,
  levelFive,
  levelFour,
  levelOne,
  levelThree,
  levelTwo,
  presentCommands,
  presentReply,
  quickstart,
  screen,
  statesFixtures,
} from "./mockups/snippets"
import { ResultsTable, Screenshots } from "./mockups/benchmark"
import { Install } from "./mockups/install"
import { ValidateChecks } from "./mockups/validate-checks"

export default function Mockups() {
  return (
    <Article>
      <DocTitle
        eyebrow="Get started"
        title="Mockups"
        description="Sketch a screen as TSX with your project's own components and fixture data, then build it into one offline HTML file and check it."
      />

      <H2 id="quickstart">Quickstart</H2>
      <P>
        From an empty folder to a validated <Code>out.html</Code>: the commands below, one line in{" "}
        <Code>src/index.css</Code> and one file. You need Node 22.12 or newer. This one uses Eskais UI; any shadcn
        project works the same.
      </P>
      <Pre code={quickstart} language="bash" />
      <Ol>
        <li>Create a Vite app with Tailwind and a components.json, without prompts.</li>
        <li>
          Add the <Code>@eskais</Code> registry to <Code>components.json</Code>.
        </li>
        <li>
          Install the theme, two components and the mockup CLI (see <A to="/docs/mockups#install">Install</A>).{" "}
          <Code>--overwrite</Code> replaces the <Code>button.tsx</Code> and <Code>utils.ts</Code> that{" "}
          <Code>shadcn init</Code> wrote, and <Code>-y</Code> accepts the new theme.
        </li>
        <li>
          Write the screen, put <Code>@layer ui-sdk;</Code> on the first line of <Code>src/index.css</Code> (see{" "}
          <A to="/docs/installation#stylesheet">Installation</A>), and validate.
        </li>
      </Ol>
      <Pre code={helloScreen} title=".mockups/hello/screen.tsx" />
      <P>
        <Code>validate</Code> builds the page and prints where it wrote it; open that file in a browser. In an existing
        project with a <Code>components.json</Code>, install the CLI (
        <Code>npm install -D -E @eskais/mockup@&lt;version&gt;</Code>, see <A to="/docs/mockups#install">Install</A>),
        then write the screen and validate.
      </P>
      <Pre code={helloOutput} language="plaintext" />

      <H2 id="agents">For agents</H2>
      <P>
        An agent follows the same loop with the <Code>eskais-mockup</Code> skill. Install it into the project (see{" "}
        <A to="/docs/agent-skills">Agent skills</A> for pointing your agent at it):
      </P>
      <Pre
        code={`npx skills@${skillsCliVersion} add p-otero/eskais-ui@${releaseTag} --full-depth --skill eskais-mockup -a universal -y`}
        language="bash"
      />
      <P>Then ask for a screen in plain words:</P>
      <Pre code={agentPrompt} language="plaintext" title="Prompt" />
      <Ol>
        <li>
          The agent runs <Code>inspect</Code> to learn the project's components instead of reading their sources, and{" "}
          <Code>inspect --registry</Code> or <Code>--sdk</Code> when a part is missing.
        </li>
        <li>
          It writes <Code>screen.tsx</Code>, <Code>fixtures.ts</Code> and, when needed, <Code>parts/</Code> and{" "}
          <Code>gaps.ts</Code>, walking the <A to="/docs/mockups#levels">five levels</A> in order.
        </li>
        <li>
          It runs <Code>validate</Code> until it prints <Code>ok</Code>, fixing each <Code>file:line:col</Code> line.
        </li>
        <li>
          It builds a page per state and theme, captures each as a PNG (it never reads the HTML) and runs{" "}
          <Code>gallery</Code>.
        </li>
        <li>
          It <A to="/docs/mockups#present">presents every screen</A>: each screenshot as an image in its reply, with its{" "}
          <Code>out-*.html</Code> path, a link to the gallery and a count that matches the one <Code>gallery</Code>{" "}
          printed. Then it reports the summary: what to install, the parts it proposes, the UI SDK parts it used and
          why, and the gaps.
        </li>
      </Ol>
      <P>
        The skill runs the CLI the project has, from npm or the registry, and asks before installing one. Every rule it
        follows is on this page.
      </P>

      <Install />

      <H2 id="levels">The five levels</H2>
      <P>
        Each part of a screen comes from the first level that can express it, and no level is skipped. The levels keep a
        mockup honest: it shows what the project can build today, and records what it can't.
      </P>
      <H3 id="level-1">1. The project's components</H3>
      <P>
        Whatever the project has, its own or installed from a registry, through its aliases. <Code>inspect</Code> lists
        them and <Code>inspect Button Card</Code> prints each one's import line, props and variants.
      </P>
      <Pre code={levelOne} />
      <H3 id="level-2">2. Registry items the project hasn't installed</H3>
      <P>
        Import an item as <Code>@registry/&lt;name&gt;</Code>. The name is looked up in the registries of{" "}
        <Code>components.json</Code>, in order, then in shadcn/ui's own in the project's style;{" "}
        <Code>@registry/@magicui/marquee</Code> names the registry. <Code>build</Code> fetches it and its{" "}
        <Code>registryDependencies</Code> into <Code>.mockups/.registry/&lt;ref&gt;/</Code> (the commit pinned in the
        URL, or a hash of the URL), with their icons, <Code>cssVars</Code> and <Code>css</Code> as{" "}
        <Code>shadcn add</Code> would write them, and records the install command in <Code>manifest.install</Code>.
        Their <Code>@import</Code> and <Code>@plugin</Code> rules wait for the install. Only <Code>inspect</Code> and{" "}
        <Code>build</Code> use the network; the page stays offline.
      </P>
      <Pre code={levelTwo} />
      <Pre code={inspectRegistry} language="plaintext" title="inspect --registry" />
      <H3 id="level-3">3. A composition in parts/</H3>
      <P>
        A component the screen proposes, built from levels 1 and 2 in <Code>.mockups/&lt;name&gt;/parts/</Code>. Each
        one with a <Code>&lt;Name&gt;Props</Code> type is recorded in <Code>manifest.proposed</Code> with its props.
      </P>
      <Pre code={levelThree} />
      <H3 id="level-4">4. Headless primitives, with a reason</H3>
      <P>
        Only for behaviour no component has. A project on Radix or Base UI imports what it declares; one with UI SDK
        imports from a public <Code>@ui-sdk/react/&lt;subpath&gt;</Code>, style it only with the project's tokens,{" "}
        <Code>cn</Code>/<Code>cva</Code> and visual parts, and say why on a <Code>{"// sdk-reason:"}</Code> line. It's
        recorded in <Code>manifest.sdkParts</Code>; a part without the line fails <Code>validate</Code>, and a primitive
        that duplicates an installed part (a dialog, a select) is a warning.
      </P>
      <Pre code={levelFour} />
      <Pre code={inspectSdk} language="plaintext" title="inspect --sdk" />
      <H3 id="level-5">5. A recorded gap, never a raw control</H3>
      <P>
        No bare <Code>&lt;button&gt;</Code>, <Code>&lt;input&gt;</Code>, <Code>&lt;select&gt;</Code> or{" "}
        <Code>&lt;textarea&gt;</Code>. When no level reaches the design, leave that part out and record it in{" "}
        <Code>gaps.ts</Code>, so a review sees what the screen would cost.
      </P>
      <Pre code={levelFive} language="ts" />

      <H2 id="commands">Commands</H2>
      <DocTable
        label="Commands"
        head={["Command", "What it does"]}
        rows={[
          [
            <Code key="c">inspect</Code>,
            "Prints the project, its stylesheet, Tailwind and React versions, themes, providers in the app entry, whether a .mockups/wrapper.tsx exists, and the value exports of every file in the ui, components, lib and hooks aliases. The list grows with the project, with no limit.",
          ],
          [
            <Code key="c">inspect Names…</Code>,
            "Prints each component's import line, its *Props type and its cva variants: a cheaper read than the source. The size follows the component: about 80 tokens for Button, 230 for Badge and 1,000 for Dialog with its parts.",
          ],
          [
            <Code key="c">inspect --registry</Code>,
            "Lists the items of each registry in components.json (of shadcn/ui without any) that the project hasn't installed, with one-line descriptions, and caches the registry index under .mockups/.registry. Namespaces after it, such as @shadcn, pick registries.",
          ],
          [
            <Code key="c">inspect --sdk [name…]</Code>,
            "In a project with UI SDK: without a name, lists the public @ui-sdk/react subpaths it installs and their parts. With names, prints each primitive's import line and parts.",
          ],
          [
            <Code key="c">build name</Code>,
            "Bundles .mockups/name/screen.tsx into out.html, fetching @registry/ items first, and writes manifest.json.",
          ],
          [
            <Code key="c">validate name</Code>,
            "Builds the page, checks the page and the sources, prints every problem and then the install, proposed, sdkParts, gaps and screenshots summary.",
          ],
          [
            <Code key="c">gallery [dir]</Code>,
            "Writes dir/gallery.html (.mockups by default) with every out-*.png screenshot, grouped by screen, state and theme and linked to its page, then lists them and prints the total. Exits 1 when there are none.",
          ],
          [
            <Code key="c">classes [paths…]</Code>,
            "Compiles every class in the sources (class attributes, cn() and cva() arguments, variables named for classes) with the project's Tailwind and stylesheet, and lists each one that generates no CSS with its file:line. Exits 1 when there is one.",
          ],
          [
            <Code key="c">clean [name]</Code>,
            "Removes one mockup, or the whole .mockups folder without a name. A name that would reach outside .mockups is refused.",
          ],
          [<Code key="c">--help, --version</Code>, "Prints the usage, or the version."],
        ]}
      />
      <DocTable
        label="Flags"
        head={["Flag", "Commands", "Effect"]}
        rows={[
          [<Code key="f">--registry</Code>, "inspect", "Lists the registry items the project hasn't installed."],
          [<Code key="f">--sdk</Code>, "inspect", "Lists the installed UI SDK subpaths, or details the named ones."],
          [
            <Code key="f">--json</Code>,
            "inspect, validate, gallery, classes",
            "Prints JSON instead of text; validate gives each problem its severity.",
          ],
          [
            <Code key="f">--strict</Code>,
            "build, validate",
            "Makes every warning a problem (exit 1) and a misused flag a usage error (exit 2). A future minor release makes it the default.",
          ],
          [
            <Code key="f">--no-agent</Code>,
            "validate",
            "Skips the agent check, which opens each page in a headless browser.",
          ],
          [<Code key="f">--allow class,…</Code>, "classes", "Classes to accept although they generate no CSS."],
          [
            <Code key="f">--gallery</Code>,
            "build, validate",
            "Writes .mockups/gallery.html after a passing run and prints its path and count last.",
          ],
          [<Code key="f">--project dir</Code>, "all", "The project folder, when it isn't the current one."],
          [<Code key="f">--css file</Code>, "all", "Another stylesheet; the tsconfig stays the project's."],
          [<Code key="f">--tsconfig file</Code>, "all", "Another tsconfig for the aliases and the type check."],
          [
            <Code key="f">--tailwind dir</Code>,
            "all",
            "A folder whose packages resolve Tailwind, such as apps/web in a workspace where only the app installs it. Without it, the workspace root, its packages and pnpm's or Bun's store are searched.",
          ],
          [
            <Code key="f">--state name|all</Code>,
            "build, validate",
            "Renders a named state from fixtures.ts into out-<state>-<theme>.html; all builds each (--out takes {state}).",
          ],
          [<Code key="f">--max n</Code>, "build, validate", "How many problems to print (20 by default)."],
          [<Code key="f">--theme name</Code>, "build, validate", "Applies a theme, such as compact."],
          [
            <Code key="f">--scheme light|dark|system</Code>,
            "build, validate",
            "Fixes the colour scheme; system (the default) follows the viewer.",
          ],
          [<Code key="f">--out file</Code>, "build, validate", "Where to write the page instead of out.html."],
        ]}
      />
      <P>
        Exit codes: <Code>0</Code> fine, <Code>1</Code> problems to fix, <Code>2</Code> an environment or usage error,
        such as no <Code>components.json</Code>, an unknown flag, an import that doesn't resolve, an unreachable
        registry, or a fetched item whose npm packages the project doesn't declare. A flag the command doesn't read (
        <Code>--json</Code> on <Code>build</Code>), a value given to a switch (<Code>--json=yes</Code>) or a second
        mockup name is a warning on stderr that names the commands taking it, and leaves the exit code as it is;{" "}
        <Code>--strict</Code> makes these exit <Code>2</Code>, and a future minor release makes it the default. An
        unexpected error is one line and exit <Code>1</Code>; <Code>--debug</Code> or <Code>DEBUG=eskais-mockup</Code>{" "}
        prints its stack.
      </P>
      <P>
        Environment: <Code>ESKAIS_MOCKUP_BROWSER</Code> (or <Code>CHROME_PATH</Code>) names the Chrome, Chromium or Edge
        the agent check opens; without it the CLI looks where each installs, then on the <Code>PATH</Code>.{" "}
        <Code>REGISTRY_URL</Code> replaces shadcn/ui's registry for a project whose <Code>components.json</Code> has
        none.
      </P>

      <H2 id="files">The files</H2>
      <Pre code={layout} language="plaintext" />
      <Ul>
        <li>
          <Code>screen.tsx</Code> default-exports one component whose data comes in as props, defaulting to the
          fixtures. Presentational only: no fetching, no <Code>window</Code>, no router. Behaviour is React state.
        </li>
        <li>
          <Code>fixtures.ts</Code> types the data and exports a sample. Reuse the project's own types when they import
          through an alias. It may export <Code>states</Code>, an object of named states, each the props the screen gets
          in it; <Code>build --state empty</Code> renders one, <Code>--state all</Code> every one.
        </li>
        <li>
          <Code>parts/</Code> and <Code>gaps.ts</Code> are levels 3 to 5. <Code>wrapper.tsx</Code> is optional and
          shared by every mockup: add it when a screen needs a provider the app entry installs.
        </li>
        <li>
          <Code>manifest.json</Code> records the date, theme and scheme, hashes of the screen and fixtures, the project
          components the page bundled, <Code>install</Code>, <Code>proposed</Code>, <Code>sdkParts</Code>,{" "}
          <Code>gaps</Code> and the size.
        </li>
      </Ul>
      <Pre code={screen} title=".mockups/team/screen.tsx" />
      <Pre code={statesFixtures} title=".mockups/team/fixtures.ts (states)" />

      <ValidateChecks />

      <H2 id="present">Present every screen</H2>
      <P>
        A mockup is for looking at, so it isn't done until the person has seen every screen in every state and theme.
        Build one page per state and theme, named <Code>out-&lt;state&gt;-&lt;theme&gt;.html</Code> in the mockup's
        folder (the theme is the last segment: <Code>light</Code>, <Code>dark</Code>, <Code>system</Code> or a theme
        name such as <Code>compact</Code>), and capture each as a PNG with the same name beside it, with any browser.
        Then run <Code>gallery</Code>:
      </P>
      <Pre code={presentCommands} language="bash" />
      <Pre code={galleryOutput} language="plaintext" title="gallery" />
      <P>
        <Code>gallery.html</Code> groups the screenshots by screen, then state, then theme, under headings, with alt
        text such as <Code>team, empty state, dark theme</Code> and each image linked to its page. It is one file with
        relative paths, lazy-loaded images, no script and no network: it opens from <Code>file://</Code>, and the{" "}
        <Code>.mockups</Code> folder can be zipped and shared. With no screenshots, <Code>gallery</Code> writes nothing,
        says so and exits <Code>1</Code>; a page with no PNG is named so it can be captured.
      </P>
      <P>
        An agent with the <Code>eskais-mockup</Code> skill finishes every mockup task this way. It embeds every PNG in
        its reply with its <Code>out-*.html</Code> path, links the gallery and checks that the number of images equals
        the count <Code>gallery</Code> printed. It never only lists or describes a screen the person hasn't seen, and a
        coordinator relaying a worker's mockups keeps the images too.
      </P>
      <Pre code={presentReply} language="md" title="The agent's reply" />

      <H2 id="why">Why mockups in TSX</H2>
      <P>
        An agent asked for a mockup usually writes one HTML file. It looks right, but it re-implements the styles,
        dialogs, menus and keyboard handling by hand, and nothing of it survives into the real screen. We measured the
        difference on one screen.
      </P>

      <H3 id="method">Method</H3>
      <Ul>
        <li>
          The same model on both sides, DeepSeek V4.1 Flash with maximum thinking, the same brief and fresh threads.
          Neither side had built the screen before.
        </li>
        <li>
          The screen, "API keys": a page header with an action; Active and Revoked tabs with counts; a six-column table
          with scope badges and a row menu; a create-key dialog with a required name, scope checkboxes, an expiry select
          and a show-once key with Copy; a revoke confirmation that moves rows between tabs; an empty state; light and
          dark from <Code>prefers-color-scheme</Code>.
        </li>
        <li>A wrote one hand-written HTML file. B wrote a TSX mockup and built it with this CLI.</li>
        <li>Both covered the whole brief with no console errors.</li>
        <li>
          The numbers were measured from the provider's usage logs, not reported by the agents. Cost is what the tokens
          would cost at API prices.
        </li>
      </Ul>

      <H3 id="results">Results</H3>
      <ResultsTable />

      <H3 id="screenshots">The two screens</H3>
      <P>Both screenshots follow the site's light or dark theme.</P>
      <Screenshots />

      <H3 id="takeaways">What changed</H3>
      <Ul>
        <li>
          B needed one <Code>validate</Code> run: the problems came back as lines to fix, not as screenshots to read.
        </li>
        <li>
          B's 21 KB of TSX uses the project's real components and can be the start of the real screen. A's 2,720 lines
          of HTML are thrown away and re-implement dialogs, menus, focus and keyboard handling by hand.
        </li>
        <li>
          The built page is bigger for B (887 KB against 90 KB) because the components, React and fonts are inlined.
          Nobody reads it; it opens offline.
        </li>
      </Ul>
      <Alert tone="warning">
        <AlertTitle>One screen, one run</AlertTitle>
        <AlertDescription>
          This is n=1: one screen, one model, one run per side. The direction is clear, but repeat it with more screens
          and models before treating the numbers as firm. The raw numbers and how to repeat the experiment are in{" "}
          <A href="https://github.com/p-otero/eskais-ui/blob/main/packages/mockup/BENCHMARKS.md">BENCHMARKS.md</A>.
        </AlertDescription>
      </Alert>
    </Article>
  )
}
