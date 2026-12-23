// Spec: the @eskais/app-sdk npm package, packed, installed into a clean project, imported from Node and type-checked
// under both module resolutions an app uses, and its bin run, over an app of Next.js (and the starter block's), one of
// Vite and one with neither. With `--next`, a Next.js app built from the tarball serves a catch-all page whose list is
// in the server's HTML.
import { spawn, spawnSync } from "node:child_process"
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

const repo = resolve(import.meta.dirname, "..")
const packageDir = join(repo, "packages", "app-sdk")
const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"))
const versions = { ...manifest.dependencies, ...manifest.devDependencies }

const viteVersion = JSON.parse(readFileSync(join(repo, "apps", "showcase", "package.json"), "utf8")).devDependencies
  .vite

const args = process.argv.slice(2)
const manager = args.find((arg) => !arg.startsWith("--")) ?? "npm"
if (!["npm", "pnpm", "bun"].includes(manager)) throw new Error(`Unknown package manager: ${manager}`)
const given = args.find((arg) => arg.startsWith("--tarball="))?.slice("--tarball=".length)
const withNext = args.includes("--next")

function run(command, commandArgs, cwd) {
  console.log(`$ ${command} ${commandArgs.join(" ")}`)
  const result = spawnSync(command, commandArgs, { cwd, encoding: "utf8", shell: process.platform === "win32" })
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`
  if (result.status !== 0)
    throw new Error(`${command} ${commandArgs.join(" ")} exited ${String(result.status)}\n${output}`)
  return output
}

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof content === "string" ? content : JSON.stringify(content, null, 2))
  }
}

/** Builds and packs the package, or takes the tarball CI packed, and returns its absolute path. */
export function packAppSdk(destination) {
  run(process.execPath, [join(packageDir, "build.mjs")], repo)
  mkdirSync(destination, { recursive: true })
  run("npm", ["pack", "--ignore-scripts", "--pack-destination", destination], packageDir)
  const tarball = readdirSync(destination).find((file) => /^eskais-app-sdk-.*\.tgz$/.test(file))
  if (!tarball) throw new Error(`npm pack wrote no tarball in ${destination}`)
  return join(destination, tarball)
}

async function main() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "eskais-app-sdk-package-")))
  const tarball = given ? resolve(given) : packAppSdk(join(root, "packed"))
  if (!existsSync(tarball)) throw new Error(`No tarball at ${tarball}`)
  const app = join(root, "app")
  write(app, {
    "package.json": {
      name: "app-sdk-consumer",
      private: true,
      type: "module",
      dependencies: {
        "@eskais/app-sdk": `file:${tarball.replaceAll("\\", "/")}`,
        "@tanstack/query-core": versions["@tanstack/query-core"],
        "@tanstack/react-query": versions["@tanstack/react-query"],
        next: versions.next,
        react: versions.react,
        "react-dom": versions["react-dom"],
        zod: versions.zod,
      },
      devDependencies: {
        "@types/node": versions["@types/node"],
        "@types/react": versions["@types/react"],
        "@types/react-dom": versions["@types/react-dom"],
        typescript: "5.9.3",
      },
    },
    "pnpm-workspace.yaml": "minimumReleaseAge: 0\n",
    "check.mjs": `import { data, dataLabelsOf, decisionOf, DecisionKind, defineLocale, defineResource, memoryService, RefusalKind, ResourceAction, textField } from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json" with { type: "json" }
import de from "@eskais/app-sdk/locales/de.json" with { type: "json" }
import fr from "@eskais/app-sdk/locales/fr.json" with { type: "json" }
import pt from "@eskais/app-sdk/locales/pt.json" with { type: "json" }
import { DataLayer, useResourceList } from "@eskais/app-sdk/react"
import { createAppTest, createE2E, visualMatrix } from "@eskais/app-sdk/testing"
import { openApiDocument } from "@eskais/app-sdk/openapi"
import { defineAppearance } from "@eskais/app-sdk/appearance"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { defineUpload } from "@eskais/app-sdk/files"
import { useUpload } from "@eskais/app-sdk/files/react"
import { defineJob } from "@eskais/app-sdk/live"
import { useJob } from "@eskais/app-sdk/live/react"
import { defineAudit } from "@eskais/app-sdk/history"
import { useResourceHistory } from "@eskais/app-sdk/history/react"
import { defineFlow } from "@eskais/app-sdk/features"
import { useFlow } from "@eskais/app-sdk/features/react"
import { defineSettings } from "@eskais/app-sdk/settings"
import { useSettings } from "@eskais/app-sdk/settings/react"
import { backendSession } from "@eskais/app-sdk/auth"
import { useIdleTimeout } from "@eskais/app-sdk/auth/react"
import { fromNextIntl } from "@eskais/app-sdk/i18n"
import { springService } from "@eskais/app-sdk/spring"
import { useNewRows } from "@eskais/app-sdk/blocks/react"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string().min(1) })
const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  fields: { id: data(z.number()), name: textField({ label: "Name", required: true }) },
  service: memoryService(customer, { seed: 7, count: 12 }),
  title: (row) => row.name,
})
const query = { filter: {}, sort: [], size: 5, position: { page: 1 } }
const page = await customers.service.list(query, { signal: new AbortController().signal })
if (page.items.length !== 5) throw new Error("memoryService listed " + String(page.items.length) + " rows")
if (typeof DataLayer !== "function" || typeof useResourceList !== "function") throw new Error("react entry")
for (const feature of [defineUpload, useUpload, defineJob, useJob, defineAudit, useResourceHistory, defineFlow, useFlow, defineSettings, useSettings, backendSession, useIdleTimeout, fromNextIntl, springService, useNewRows])
  if (typeof feature !== "function") throw new Error("a feature entry")
if (ResourceAction.remove !== "remove") throw new Error("constants")
const people = defineResource("people", { one: "Person", other: "People", service: customers.service, title: (row) => row.name, fields: { id: data(z.number()), name: textField({ label: "Name", required: true }) } })
const locale = defineLocale("es", { base: es, messages: { resources: { people: { one: "Persona", other: "Personas" } } } })
if (people.in(locale).label(2) !== "Personas") throw new Error("a resource in a locale")
if (dataLabelsOf(locale).create("Cliente") !== "Nuevo cliente") throw new Error("the shipped catalog")
for (const [code, catalog, name, created] of [
  ["fr", fr, "Client", "Nouveau client"],
  ["de", de, "Kunde", "Neuer Kunde"],
  ["pt", pt, "Cliente", "Novo cliente"],
]) {
  const said = dataLabelsOf(defineLocale(code, { base: catalog })).create(name)
  if (said !== created) throw new Error(code + " catalog said " + said)
}
const agent = {
  snapshot: () => [],
  act: async ({ steps }) =>
    steps[0].action === "remove"
      ? { ok: false, error: { step: 0, message: "remove isn't available: it's read-only. [unavailable:remove]" } }
      : { ok: true },
}
const step = await agent.act({ steps: [{ ref: "Customers", action: "remove" }] })
const refusal = decisionOf(step.error)
if (refusal?.kind !== DecisionKind.denied || refusal.code !== RefusalKind.unavailable || refusal.rule !== "remove")
  throw new Error("an agent's step read " + JSON.stringify(refusal))
if ([createAppTest, createE2E, visualMatrix].some((part) => typeof part !== "function")) throw new Error("the testing entry")
const contract = openApiDocument({ resources: [customers] })
if (contract.paths["/api/customers"].get.operationId !== "customers_list") throw new Error("the OpenAPI document")
const look = defineAppearance({ storage: memoryPreferences(), themes: ["default", "glass"], crossTab: false })
if (!look.script().includes("data-theme") || look.attributes()["data-color-scheme"] !== "system") throw new Error("the appearance entry")
console.log("imports ok")
`,
    "src/check.ts": `import {
  data,
  decisionOf,
  defineLocale,
  defineResource,
  memoryService,
  textField,
  type Decision,
  type ResourceService,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json" with { type: "json" }
import { DataLayer, useResourceList } from "@eskais/app-sdk/react"
import { createE2E, visualMatrix, type CreateE2EOptions, type VisualMatrixInput } from "@eskais/app-sdk/testing"
import de from "@eskais/app-sdk/locales/de.json" with { type: "json" }
import { openApiDocument, type OpenApiDocument } from "@eskais/app-sdk/openapi"
import { defineAppearance, type AppearanceSettings } from "@eskais/app-sdk/appearance"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string() })
export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  fields: { id: data(z.number()), name: textField({ label: "Name", required: true }) },
  service: memoryService(customer, { seed: 7, count: 12 }),
  title: (row) => row.name,
})
export const service: ResourceService<z.infer<typeof customer>, number> = customers.service
export const parts = [DataLayer, useResourceList] as const
export const german = defineLocale("de", { base: de })
export const contract: OpenApiDocument = openApiDocument({ resources: [customers] })
export const look: AppearanceSettings<"default" | "glass", "default"> = defineAppearance({
  themes: ["default", "glass"],
  palettes: ["default"],
})
export const agentStep = (error: unknown): Decision | undefined => decisionOf(error)
export const browser: [typeof createE2E, typeof visualMatrix] = [createE2E, visualMatrix]
export type Browser = [CreateE2EOptions, VisualMatrixInput]
export const locale = defineLocale.strict("en", {
  resources: [customers],
  messages: { ...en, resources: { customers: { one: "Customer", other: "Customers", fields: { name: "Name" } } } },
})
`,
    "next-src/next.ts": `import { useNextRouter, ScreenHydration, type NextScreen } from "@eskais/app-sdk/next"
import { navPage, nextSession, resourceHandler, resourcePage, type NextPage } from "@eskais/app-sdk/next/server"
import { createSession, defineNav, navItem } from "@eskais/app-sdk"

import { customers } from "../src/check.ts"

const nav = defineNav({ items: [navItem(customers)] })
const getSession = nextSession(({ cookies }) => createSession({ user: cookies.get("user")?.value ?? null }))
export const page: NextPage = navPage(nav, { render: (screen) => (screen.resource ? screen.resource.key : screen.item.id), session: getSession })
export const one: NextPage = resourcePage(customers, { render: (screen: NextScreen) => screen.resource.key })
export const { GET, POST } = resourceHandler(customers, { session: getSession })
export const client = [useNextRouter, ScreenHydration] as const
`,
    "tsconfig.json": {
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        jsx: "react-jsx",
        strict: true,
        noEmit: true,
        lib: ["ES2023", "DOM"],
        types: [],
        allowImportingTsExtensions: true,
        resolveJsonModule: true,
      },
      include: ["src"],
    },
    // Spec: an app module as a Vite or Next.js app writes it, with the path alias of its tsconfig and JSX it imports.
    "aliased/tsconfig.json": {
      extends: "../tsconfig.json",
      compilerOptions: { paths: { "@/*": ["./src/*"] } },
      include: ["src"],
    },
    "aliased/src/app.ts": `import en from "@eskais/app-sdk/locales/en.json"
import { defineApp, defineLocale, defineNav } from "@eskais/app-sdk"
import { invoices } from "@/resources/invoices"

const Permission = { invoicesRead: "invoices.read" } as const

export const nav = defineNav({ items: [] })

export const app = defineApp({
  resources: [invoices],
  permissions: Permission,
  locales: [defineLocale("en", { base: en })],
})
`,
    "aliased/src/resources/invoices.tsx": `import { data, defineResource, memoryService, textField, withUi } from "@eskais/app-sdk"
import { z } from "zod"

const invoice = z.object({ id: z.number(), number: z.string() })
export const invoices = defineResource("invoices", {
  one: "Invoice",
  other: "Invoices",
  service: memoryService(invoice, { seed: 1, count: 3 }),
  title: (row) => row.number,
  fields: {
    id: data(z.number()),
    number: withUi(textField, { cell: ({ value }) => <b>{value}</b> })({ label: "Number" }),
  },
})
`,
    "tsconfig.next.json": {
      extends: "./tsconfig.json",
      // Spec: as every Next.js app does; Next's own declarations don't check without it.
      compilerOptions: { types: ["node"], skipLibCheck: true, lib: ["ES2024", "DOM", "DOM.Iterable"] },
      include: ["next-src"],
    },
    "tsconfig.node.json": {
      extends: "./tsconfig.json",
      compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" },
    },
  })
  run(manager, ["install"], app)
  for (const file of ["next/use-next-router.js", "next/screen-hydration.js", "react/data-layer.js"]) {
    const built = readFileSync(join(app, "node_modules", "@eskais", "app-sdk", "dist", file), "utf8")
    if (!built.startsWith('"use client"')) throw new Error(`dist/${file} lost its "use client" directive`)
  }
  const imported = run("node", ["check.mjs"], app)
  if (!imported.includes("imports ok")) throw new Error(`check.mjs didn't finish\n${imported}`)
  const exec = manager === "npm" ? ["npx", "--no-install"] : manager === "pnpm" ? ["pnpm", "exec"] : ["bunx"]
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.json"], app)
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.node.json"], app)
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.next.json"], app)
  run(exec[0], [...exec.slice(1), "app-sdk", "routes", "--from", "@/resources", "--resource", "customers"], app)
  if (!existsSync(join(app, "src", "routes", "customers", "index.tsx"))) throw new Error("app-sdk routes wrote nothing")
  noBundler(app, "a Next.js app")
  appChecks(exec, join(app, "aliased"), "a Next.js app")
  starterChecks(exec, app)
  checksElsewhere(exec, root, tarball)
  if (withNext) await nextApp(app, exec)
  console.log(`@eskais/app-sdk package check passed with ${manager} in ${app}`)
}

function appChecks(exec, cwd, name) {
  const started = performance.now()
  const checked = run(exec[0], [...exec.slice(1), "app-sdk", "check"], cwd)
  if (!/^0 errors/mu.test(checked)) throw new Error(`app-sdk check failed on ${name}\n${checked}`)
  console.log(`app-sdk check on ${name}: ok in ${String(Math.round(performance.now() - started))} ms`)
}

// Spec: `firstScreenChunk` from a project's own `vite.config.ts`: its types fit Vite's, and the build puts the modules
// the entry loads, which a route shares, in one chunk, while the route keeps its own.
function viteBuild(exec, cwd) {
  write(cwd, {
    "vite.config.ts": `import { firstScreenChunk } from "@eskais/app-sdk/vite"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [firstScreenChunk()],
  build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: "shared", test: /words/ }] } } } },
})
`,
    "tsconfig.node.json": {
      compilerOptions: { module: "nodenext", strict: true, noEmit: true, types: ["node"] },
      include: ["vite.config.ts"],
    },
    "index.html": `<!doctype html><div id="app"></div><script type="module" src="/first/main.js"></script>`,
    "first/main.js": `import { words } from "./words.js"
document.querySelector("#app").textContent = words("home")
if (location.pathname === "/orders") import("./orders.js").then((route) => route.render())
`,
    "first/words.js": `export const words = (value) => ["words", value].join(":")\n`,
    "first/orders.js": `import { words } from "./words.js"\nexport const render = () => words("orders")\n`,
  })
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.node.json"], cwd)
  const built = run(exec[0], [...exec.slice(1), "vite", "build"], cwd)
  if (!built.includes("first-screen chunks go in one")) throw new Error(`firstScreenChunk grouped nothing\n${built}`)
  const assets = readdirSync(join(cwd, "dist", "assets")).filter((file) => file.endsWith(".js"))
  if (assets.length !== 2) throw new Error(`firstScreenChunk left ${assets.join(", ")}: one chunk and the route's`)
  console.log("firstScreenChunk in a Vite app: ok")
}

// Spec: the library alone brings no bundler: only Vite, or the project itself, may.
function noBundler(cwd, name) {
  const packages = join(cwd, "node_modules")
  const found = [packages, join(packages, ".pnpm")]
    .filter(existsSync)
    .flatMap((folder) => readdirSync(folder))
    .filter((entry) => /^@?rolldown/u.test(entry))
  if (found.length > 0) throw new Error(`Installing the package in ${name} brought ${found.join(", ")}`)
}

// Spec: `npx app-sdk check` right after `shadcn add app-next-backend`: the block, and the fields it writes its resource
// with, as the registry installs them.
function starterChecks(exec, app) {
  const starter = join(app, "starter")
  cpSync(join(repo, "registry", "blocks", "app-next-backend", "admin"), join(starter, "src", "admin"), {
    recursive: true,
  })
  write(starter, { "tsconfig.json": { compilerOptions: { paths: { "@/*": ["./src/*"] } } } })
  const packages = installItem("fields", starter)
  run(manager, [manager === "npm" ? "install" : "add", ...packages], app)
  appChecks(exec, starter, "the starter block")
}

// Spec: what `name` installs and what that depends on, copied where shadcn puts it; answers the npm packages they need.
function installItem(name, app) {
  const { items } = JSON.parse(readFileSync(join(repo, "registry.json"), "utf8"))
  const folders = { "registry:ui": "components/ui", "registry:lib": "lib" }
  const visited = new Set()
  const packages = new Set()
  const visit = (reference) => {
    const itemName = reference.replace("@eskais/", "")
    if (visited.has(itemName)) return
    visited.add(itemName)
    const item = items.find((entry) => entry.name === itemName)
    if (item === undefined) throw new Error(`${name} depends on ${itemName}, which registry.json doesn't have`)
    for (const { path, type } of item.files ?? [])
      if (type in folders) cpSync(join(repo, path), join(app, "src", folders[type], basename(path)))
    for (const spec of item.dependencies ?? [])
      if (!spec.startsWith("@eskais/app-sdk@")) packages.add(spec in versions ? `${spec}@${versions[spec]}` : spec)
    for (const dependency of item.registryDependencies ?? []) visit(dependency)
  }
  visit(name)
  return [...packages]
}

function checksElsewhere(exec, root, tarball) {
  const project = (name, devDependencies) => {
    const dir = join(root, name)
    cpSync(join(root, "app", "aliased"), dir, { recursive: true })
    write(dir, {
      "package.json": {
        name,
        private: true,
        type: "module",
        dependencies: {
          "@eskais/app-sdk": `file:${tarball.replaceAll("\\", "/")}`,
          react: versions.react,
          zod: versions.zod,
        },
        devDependencies,
      },
      "pnpm-workspace.yaml": "minimumReleaseAge: 0\n",
      "tsconfig.json": { compilerOptions: { jsx: "react-jsx", paths: { "@/*": ["./src/*"] } }, include: ["src"] },
    })
    run(manager, ["install"], dir)
    return dir
  }
  const viteApp = project("vite-app", {
    vite: viteVersion,
    typescript: "5.9.3",
    "@types/node": versions["@types/node"],
  })
  appChecks(exec, viteApp, "a Vite app")
  viteBuild(exec, viteApp)

  const plain = project("plain-app", {})
  noBundler(plain, "an app without a bundler")
  const add = { npm: "npm install -D rolldown", pnpm: "pnpm add -D rolldown", bun: "bun add -d rolldown" }[manager]
  const refused = spawnSync(exec[0], [...exec.slice(1), "app-sdk", "check"], {
    cwd: plain,
    encoding: "utf8",
    shell: process.platform === "win32",
  })
  if (refused.status === 0 || !`${refused.stdout}${refused.stderr}`.includes(add))
    throw new Error(`app-sdk check didn't say "${add}"\n${refused.stdout}${refused.stderr}`)
  const [command, ...addArgs] = add.split(" ")
  run(command, addArgs, plain)
  appChecks(exec, plain, "an app that added Rolldown")
}

const nextFiles = {
  "next.config.mjs": "export default {}\n",
  "app/layout.tsx": `import { connection } from "next/server"
import type { ReactNode } from "react"

import { Providers } from "./providers"

export default async function Layout({ children }: { children: ReactNode }) {
  await connection()
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
`,
  "app/locale.ts": `import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"

export const locale = defineLocale("en", { base: en })
`,
  "app/providers.tsx": `"use client"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { locale } from "./locale"

export function Providers({ children }: { children: ReactNode }) {
  const router = useNextRouter()
  return (
    <DataLayer router={router} locale={locale}>
      {children}
    </DataLayer>
  )
}
`,
  "app/resources.ts": `import { data, defineNav, defineResource, memoryService, navItem, textField } from "@eskais/app-sdk"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string() })
export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  fields: { id: data(z.number()), name: textField({ label: "Name", required: true }) },
  service: memoryService(customer, { rows: [{ id: 1, name: "Server Rendered Ltd" }, { id: 2, name: "Second" }] }),
  title: (row) => row.name,
})
export const nav = defineNav({ items: [navItem(customers)] })
`,
  "app/screen.tsx": `"use client"
import { useResourceList } from "@eskais/app-sdk/react"

import { customers } from "./resources"

export function Screen() {
  const { rows } = useResourceList(customers)
  return <ul>{rows.map((row) => <li key={row.id}>{row.name}</li>)}</ul>
}
`,
  "app/[[...path]]/page.tsx": `import { navPage } from "@eskais/app-sdk/next/server"

import { locale } from "../locale"
import { nav } from "../resources"
import { Screen } from "../screen"

const page = navPage(nav, { render: () => <Screen />, locale })
export default page.Page
export const generateMetadata = page.generateMetadata
`,
}

async function freePort() {
  const server = createServer()
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready))
  const { port } = server.address()
  await new Promise((closed) => server.close(closed))
  return port
}

// Spec: a Next.js app on the installed tarball; the server's HTML of its catch-all list holds the rows.
async function nextApp(app, exec) {
  const site = join(app, "next-app")
  write(site, nextFiles)
  run(exec[0], [...exec.slice(1), "next", "build", "next-app"], app)
  const port = String(await freePort())
  const server = spawn(exec[0], [...exec.slice(1), "next", "start", "next-app", "--port", port], {
    cwd: app,
    shell: process.platform === "win32",
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "inherit"],
  })
  try {
    await new Promise((ready) => server.stdout.on("data", (chunk) => String(chunk).includes("Ready") && ready()))
    const list = await fetch(`http://localhost:${port}/customers`)
    const html = await list.text()
    if (!html.includes("<li>Server Rendered Ltd</li>"))
      throw new Error(`The list isn't in the server's HTML:\n${html.slice(0, 500)}`)
    if (!html.includes("<title>Customers</title>")) throw new Error("generateMetadata didn't title the list")
    const create = await (await fetch(`http://localhost:${port}/customers/new`)).text()
    if (!create.includes("<title>New customer</title>"))
      throw new Error("the shipped catalog didn't title the create page")
    const missing = await fetch(`http://localhost:${port}/customers/999`)
    if (missing.status !== 404) throw new Error(`An unknown id answered ${String(missing.status)}`)
    console.log("Next.js app on the packed package: list server-rendered, title set, unknown id 404")
  } finally {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"])
    else process.kill(-server.pid, "SIGTERM")
    server.stdout.destroy()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main()
