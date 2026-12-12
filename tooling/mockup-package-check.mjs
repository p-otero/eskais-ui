// Spec: the @eskais/mockup npm package, packed, installed into clean projects without Eskais UI or UI SDK, and run there.
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"

const repo = resolve(import.meta.dirname, "..")
const { version } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"))
const token = "test-token"

const yarn = ["npx", "-y", "@yarnpkg/cli-dist@4.10.3"]
const managers = {
  npm: { add: ["npm", "install", "-D"], exec: ["npx", "--no-install", "eskais-mockup"] },
  pnpm: { add: ["pnpm", "add", "-D"], exec: ["pnpm", "exec", "eskais-mockup"] },
  yarn: { add: [...yarn, "add", "-D"], exec: [...yarn, "exec", "eskais-mockup"] },
  bun: { add: ["bun", "add", "-d"], exec: ["bunx", "eskais-mockup"] },
}

const args = process.argv.slice(2)
const manager = args.find((arg) => !arg.startsWith("--")) ?? "npm"
const given = args.find((arg) => arg.startsWith("--tarball="))?.slice("--tarball=".length)
// Spec: --source runs the copied source with Bun instead, which has to behave the same.
const bunSource = args.includes("--source")
  ? { exec: ["bun", join(repo, "packages", "mockup", "src", "cli.ts")] }
  : undefined
const commands = managers[manager]
if (commands === undefined) throw new Error(`Unknown package manager: ${manager}`)

const root = realpathSync(mkdtempSync(join(tmpdir(), "eskais mockup package ")))

function run([command, ...rest], cwd, env = {}) {
  const line = [command, ...rest].map((arg) => (/[\s()]/.test(arg) ? `"${arg}"` : arg)).join(" ")
  return new Promise((done, fail) => {
    const child = spawn(line, { cwd, shell: true, env: { ...process.env, CI: "1", ...env } })
    let output = ""
    child.stdout.on("data", (data) => (output += String(data)))
    child.stderr.on("data", (data) => (output += String(data)))
    child.on("error", fail)
    child.on("close", (code) => done({ code, output: output.replaceAll("\r\n", "\n") }))
  })
}

async function must(command, cwd, env) {
  const result = await run(command, cwd, env)
  if (result.code !== 0) throw new Error(`${command.join(" ")} exited ${result.code} in ${cwd}\n${result.output}`)
  return result.output
}

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    const file = join(dir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2))
  }
}

function assert(condition, message, output = "") {
  if (!condition) throw new Error(`${message}\n${output}`)
}

const button = (utils) => `import type { ComponentProps } from "react"
import { cn } from "${utils}"

type ButtonProps = ComponentProps<"button"> & { variant?: "default" | "outline" }

export function Button({ className, variant = "default", ...props }: ButtonProps) {
  return <button data-variant={variant} className={cn("rounded-md px-4", className)} {...props} />
}
`
const utils = `export function cn(...classes: (string | undefined)[]) {
  return classes.filter(Boolean).join(" ")
}
`

// Spec: shadcn's registry serves icons in every library, and a bare registry dependency that means shadcn/ui's.
const registryItems = {
  shadcn: {
    chip: {
      name: "chip",
      type: "registry:ui",
      registryDependencies: ["dot", "button"],
      files: [
        {
          path: "registry/base-nova/ui/chip.tsx",
          type: "registry:ui",
          content: `"use client"

import { cn } from "@/lib/utils"
import { Dot } from "@/registry/base-nova/ui/dot"
import { Button } from "@/registry/base-nova/ui/button"
import { IconPlaceholder } from "@/app/(create)/components/icon-placeholder"

export function Chip({ label }: { label: string }) {
  return (
    <Button className={cn("gap-2")}>
      <Dot />
      <IconPlaceholder
        lucide="XIcon"
        tabler="IconX"
        className="size-4"
      />
      {label}
    </Button>
  )
}
`,
        },
      ],
    },
    dot: {
      name: "dot",
      type: "registry:ui",
      files: [
        {
          path: "registry/base-nova/ui/dot.tsx",
          type: "registry:ui",
          content: `export function Dot() {\n  return <span className="size-2 rounded-full bg-current" />\n}\n`,
        },
      ],
    },
  },
  acme: {
    pulse: {
      name: "pulse",
      type: "registry:ui",
      cssVars: { theme: { "animate-pulse-ring": "pulse-ring 1s infinite" }, light: { ring: "oklch(0.5 0.1 200)" } },
      css: { "@keyframes pulse-ring": { from: { opacity: "1" }, to: { opacity: "0" } } },
      files: [
        {
          path: "registry/acme/pulse.tsx",
          type: "registry:ui",
          content: `export function Pulse() {\n  return <span className="animate-pulse-ring bg-ring" />\n}\n`,
        },
      ],
    },
  },
}

const server = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname
  const [, registry = "", ...rest] = path.split("/")
  const items = registryItems[registry]
  const name = rest.at(-1)?.replace(/\.json$/, "") ?? ""
  const refused = registry === "acme" && request.headers.authorization !== `Bearer ${token}`
  // Spec: many third-party registries serve items but no index.
  const body =
    name === "registry" && registry === "shadcn"
      ? {
          name: "shadcn",
          items: Object.values(items).map((item) => ({
            ...item,
            files: item.files.map(({ path: file }) => ({ path: file, type: "registry:ui" })),
          })),
        }
      : items?.[name]
  response.statusCode = refused ? 401 : body === undefined ? 404 : 200
  response.end(JSON.stringify(refused || body === undefined ? { error: "no" } : body))
})
await new Promise((done) => server.listen(0, "127.0.0.1", done))
const origin = `http://127.0.0.1:${server.address().port}`
const env = { REGISTRY_URL: `${origin}/shadcn`, ACME_TOKEN: token }

const compilerOptions = {
  target: "ES2022",
  lib: ["ES2022", "DOM"],
  module: "ESNext",
  moduleResolution: "bundler",
  jsx: "react-jsx",
  strict: true,
  skipLibCheck: true,
  noEmit: true,
}
const components = (css, aliases) => ({
  style: "base-nova",
  tsx: true,
  iconLibrary: "lucide",
  tailwind: { css, config: "" },
  aliases,
  registries: {
    "@acme": { url: `${origin}/acme/{name}.json`, headers: { Authorization: "Bearer ${ACME_TOKEN}" } },
  },
})
const atAliases = {
  components: "@/components",
  ui: "@/components/ui",
  lib: "@/lib",
  hooks: "@/hooks",
  utils: "@/lib/utils",
}
const dependencies = { react: "19.3.1", "react-dom": "19.3.1", "lucide-react": "1.68.0" }
const devDependencies = { "@types/react": "19.3.0", "@types/react-dom": "19.3.0", typescript: "6.0.2" }
const postcss = { "@tailwindcss/postcss": "4.3.5", tailwindcss: "4.3.5" }

const projects = {
  vite: {
    button: "@/components/ui/button",
    files: {
      "package.json": {
        name: "vite-app",
        private: true,
        type: "module",
        dependencies,
        devDependencies: { ...devDependencies, "@tailwindcss/vite": "4.3.5", tailwindcss: "4.3.5", vite: "8.3.8" },
      },
      "components.json": components("src/index.css", atAliases),
      "tsconfig.json": {
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
        compilerOptions: { paths: { "@/*": ["./src/*"] } },
      },
      "tsconfig.app.json": {
        compilerOptions: {
          ...compilerOptions,
          composite: true,
          tsBuildInfoFile: "./node_modules/.tmp/app.tsbuildinfo",
          paths: { "@/*": ["./src/*"] },
        },
        include: ["src"],
      },
      "src/index.css": '@import "tailwindcss";\n',
      "src/lib/utils.ts": utils,
      "src/components/ui/button.tsx": button("@/lib/utils"),
    },
  },
  next: {
    button: "@/components/ui/button",
    files: {
      "package.json": {
        name: "next-app",
        private: true,
        type: "module",
        dependencies,
        devDependencies: { ...devDependencies, ...postcss },
      },
      "components.json": components("app/globals.css", atAliases),
      "tsconfig.json": {
        compilerOptions: {
          ...compilerOptions,
          jsx: "preserve",
          allowJs: true,
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./*"] },
        },
        include: ["**/*.ts", "**/*.tsx"],
        exclude: ["node_modules"],
      },
      "app/globals.css": '@import "tailwindcss";\n',
      "app/layout.tsx":
        "export default function Layout({ children }: { children: unknown }) {\n  return <ThemeProvider>{children as never}</ThemeProvider>\n}\n\nfunction ThemeProvider({ children }: { children: never }) {\n  return children\n}\n",
      "lib/utils.ts": utils,
      "components/ui/button.tsx": button("@/lib/utils"),
    },
  },
  imports: {
    button: "#components/ui/button",
    files: {
      "package.json": {
        name: "imports-app",
        private: true,
        imports: { "#components/*": "./src/components/*.tsx", "#lib/*": "./src/lib/*.ts" },
        dependencies,
        devDependencies: { ...devDependencies, ...postcss },
      },
      "components.json": components("src/index.css", {
        components: "#components",
        ui: "#components/ui",
        lib: "#lib",
        utils: "#lib/utils",
        hooks: "#hooks",
      }),
      "tsconfig.json": { compilerOptions, include: ["src"] },
      "src/index.css": '@import "tailwindcss";\n',
      "src/lib/utils.ts": utils,
      "src/components/ui/button.tsx": button("#lib/utils"),
    },
  },
  workspace: {
    button: "@workspace/ui/components/button",
    app: "apps/web",
    files: {
      "package.json": { name: "workspace", private: true, workspaces: ["apps/*", "packages/*"] },
      "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n  - "packages/*"\n',
      "apps/web/package.json": {
        name: "web",
        private: true,
        type: "module",
        dependencies: {
          "@workspace/ui": manager === "npm" ? "*" : "workspace:*",
          react: "19.3.1",
          "react-dom": "19.3.1",
        },
        devDependencies,
      },
      "apps/web/components.json": components("../../packages/ui/src/styles/globals.css", {
        components: "@/components",
        hooks: "@/hooks",
        lib: "@/lib",
        utils: "@workspace/ui/lib/utils",
        ui: "@workspace/ui/components",
      }),
      "apps/web/tsconfig.json": {
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
        compilerOptions: { paths: { "@/*": ["./src/*"], "@workspace/ui/*": ["../../packages/ui/src/*"] } },
      },
      "apps/web/tsconfig.app.json": {
        compilerOptions: {
          ...compilerOptions,
          paths: { "@/*": ["./src/*"], "@workspace/ui/*": ["../../packages/ui/src/*"] },
        },
        include: ["src"],
      },
      "apps/web/src/app.tsx": "export const app = true\n",
      "packages/ui/package.json": {
        name: "@workspace/ui",
        private: true,
        type: "module",
        version: "0.0.0",
        dependencies,
        devDependencies: { ...devDependencies, ...postcss },
        exports: { "./components/*": "./src/components/*.tsx", "./lib/*": "./src/lib/*.ts" },
      },
      "packages/ui/src/styles/globals.css": '@import "tailwindcss";\n',
      "packages/ui/src/lib/utils.ts": utils,
      "packages/ui/src/components/button.tsx": button("@workspace/ui/lib/utils"),
    },
  },
}

const hello = (specifier) => `import { Button } from "${specifier}"

import { sample, type ScreenProps } from "./fixtures"

export default function Hello({ people = sample }: ScreenProps) {
  return (
    <main className="flex flex-col gap-4 p-6">
      <Button variant="outline">Invite {people.length}</Button>
    </main>
  )
}
`
const fixtures = `export type ScreenProps = { people?: string[] }
export const sample: string[] = ["Ada"]
export const states = { empty: { people: [] }, many: { people: ["Ada", "Alan"] } } satisfies Record<string, ScreenProps>
`
const broken = (specifier) => `import { Button } from "${specifier}"

export default function Broken() {
  return (
    <div>
      <button type="button">Save</button>
      <Button variant="loud">Save</Button>
    </div>
  )
}
`
const fetched = `import { Chip } from "@registry/chip"
import { Pulse } from "@registry/@acme/pulse"

export default function Fetched() {
  return (
    <main className="p-4">
      <Chip label="New" />
      <Pulse />
    </main>
  )
}
`
const unresolved =
  'import { nothing } from "./nothing"\n\nexport default function Missing() {\n  return <p>{nothing}</p>\n}\n'

async function check(name, project, tarball) {
  const dir = join(root, `${name} app`)
  const app = join(dir, project.app ?? ".")
  write(dir, project.files)
  if (manager !== "pnpm") rmSync(join(dir, "pnpm-workspace.yaml"), { force: true })
  if (manager === "yarn")
    write(dir, { ".yarnrc.yml": "nodeLinker: node-modules\nenableGlobalCache: true\n", "yarn.lock": "" })
  const local = relative(app, tarball).replaceAll("\\", "/")
  await must([...commands.add, manager === "yarn" ? `@eskais/mockup@file:${local}` : tarball], app)
  const installed = JSON.parse(readFileSync(join(app, "package.json"), "utf8"))
  assert(installed.devDependencies["@eskais/mockup"], `${name}: no @eskais/mockup devDependency`)

  const cli = (...rest) => run([...(bunSource ? bunSource.exec : commands.exec), ...rest], app, env)
  const expectRun = async (code, rest, ...expected) => {
    const result = await cli(...rest)
    assert(result.code === code, `${name}: ${rest.join(" ")} exited ${result.code}, not ${code}`, result.output)
    for (const text of expected)
      assert(result.output.includes(text), `${name}: ${rest.join(" ")} lacks "${text}"`, result.output)
    return result.output
  }

  await expectRun(0, ["--version"], `eskais-mockup ${version}`)
  await expectRun(
    0,
    ["--help"],
    bunSource ? "bun .agents/tools/eskais-mockup/cli.ts build <name>" : "npx eskais-mockup build <name>",
  )
  await expectRun(
    0,
    ["inspect"],
    "button Button",
    "react 19.3.1",
    ...(name === "next" ? ["providers ThemeProvider"] : []),
  )
  await expectRun(0, ["inspect", "Button"], `import { Button } from "${project.button}"`, "type ButtonProps")
  await expectRun(0, ["inspect", "--sdk"], "no @ui-sdk package is installed")
  await expectRun(2, ["inspect", "--sdk", "dialog"], "no installed @ui-sdk package")
  await expectRun(0, ["inspect", "--registry", "@shadcn"], "@shadcn", "chip")

  write(join(app, ".mockups"), {
    "hello/screen.tsx": hello(project.button),
    "hello/fixtures.ts": fixtures,
    "hello/gaps.ts":
      'import { sample } from "./fixtures"\n\nexport const gaps = [{ component: "Button", missing: sample.join(), reason: "none" }]\n',
    "broken/screen.tsx": broken(project.button),
    "fetched/screen.tsx": fetched,
    "missing/screen.tsx": unresolved,
  })
  await expectRun(0, ["build", "hello"], ".mockups/hello/out.html")
  const page = readFileSync(join(app, ".mockups", "hello", "out.html"), "utf8")
  assert(/\.flex-col\s*\{/.test(page) && page.includes("Invite"), `${name}: the page lacks its styles or its text`)
  assert(!/<(?:script|link|img)[^>]+(?:src|href)="(?!data:)/.test(page), `${name}: the page loads something`)
  await expectRun(
    0,
    ["validate", "hello"],
    "ok .mockups/hello/out.html",
    "gaps 1: Button (Ada)",
    "states 2: empty, many",
    "the agent check",
  )
  await expectRun(0, ["validate", "hello", "--state", "all"], "out-empty-system.html", "out-many-system.html")
  await expectRun(1, ["validate", "broken"], ".mockups/broken/screen.tsx:6:", " bare-control ", " type TS2322")
  await expectRun(2, ["build", "missing"], "the mockup bundle failed", "./nothing")
  // Spec: Bun renders the sources as they are, so it only sees what the app itself installs.
  if (bunSource && name === "workspace") return
  await expectRun(0, ["validate", "fetched"], "ok .mockups/fetched/out.html", "install 3: chip, dot, pulse")
  const manifest = JSON.parse(readFileSync(join(app, ".mockups", "fetched", "manifest.json"), "utf8"))
  assert(
    manifest.install.map(({ command }) => command.split(" add ")[1]).join() === "chip,dot,@acme/pulse",
    `${name}: install commands`,
    JSON.stringify(manifest.install),
  )
  const fetchedPage = readFileSync(join(app, ".mockups", "fetched", "out.html"), "utf8")
  assert(fetchedPage.includes("@keyframes pulse-ring"), `${name}: the fetched item's css isn't in the page`)
  await expectRun(1, ["gallery"], "no screenshot")
  writeFileSync(join(app, ".mockups", "hello", "out.png"), Buffer.from("iVBORw0KGgo=", "base64"))
  await expectRun(0, ["gallery"], "gallery .mockups/gallery.html  1 screenshot")
  await expectRun(0, ["clean"], "removed .mockups")
  console.log(`${manager}: ${name} ok`)
}

try {
  let tarball = given === undefined ? undefined : resolve(given)
  if (tarball === undefined) {
    await must(["node", join(repo, "packages", "mockup", "build.mjs")], repo)
    const packed = join(root, "packed")
    mkdirSync(packed)
    await must(["npm", "pack", "--ignore-scripts", "--pack-destination", packed], join(repo, "packages", "mockup"))
    tarball = join(packed, readdirSync(packed)[0] ?? "")
  }
  const only = args.find((arg) => arg.startsWith("--project="))?.slice("--project=".length)
  for (const [name, project] of Object.entries(projects)) {
    if (only !== undefined && only !== name) continue
    // oxlint-disable-next-line no-await-in-loop -- one install at a time
    await check(name, project, tarball)
  }
} finally {
  server.close()
  if (!args.includes("--keep")) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
