// Spec: the @eskais/app-sdk npm package, packed, installed into a clean project, imported from Node and type-checked
// under both module resolutions an app uses, and its bin run.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

const repo = resolve(import.meta.dirname, "..")
const packageDir = join(repo, "packages", "app-sdk")
const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"))
const versions = { ...manifest.dependencies, ...manifest.devDependencies }

const args = process.argv.slice(2)
const manager = args.find((arg) => !arg.startsWith("--")) ?? "npm"
if (!["npm", "pnpm", "bun"].includes(manager)) throw new Error(`Unknown package manager: ${manager}`)
const given = args.find((arg) => arg.startsWith("--tarball="))?.slice("--tarball=".length)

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
        "@tanstack/react-query": versions["@tanstack/react-query"],
        react: versions.react,
        "react-dom": versions["react-dom"],
        zod: versions.zod,
      },
      devDependencies: { "@types/react": versions["@types/react"], typescript: "5.9.3" },
    },
    "pnpm-workspace.yaml": "minimumReleaseAge: 0\n",
    "check.mjs": `import { defineResource, memoryService, ResourceAction } from "@eskais/app-sdk"
import { DataLayer, useResourceList } from "@eskais/app-sdk/react"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string().min(1) })
const customers = defineResource()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: memoryService(customer, { seed: 7, count: 12 }),
  title: (row) => row.name,
})
const query = { filter: {}, sort: [], size: 5, position: { page: 1 } }
const page = await customers.service.list(query, { signal: new AbortController().signal })
if (page.items.length !== 5) throw new Error("memoryService listed " + String(page.items.length) + " rows")
if (typeof DataLayer !== "function" || typeof useResourceList !== "function") throw new Error("react entry")
if (ResourceAction.remove !== "remove") throw new Error("constants")
console.log("imports ok")
`,
    "src/check.ts": `import { defineResource, memoryService, type ResourceService } from "@eskais/app-sdk"
import { DataLayer, useResourceList } from "@eskais/app-sdk/react"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string() })
export const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: memoryService(customer, { seed: 7, count: 12 }),
  title: (row) => row.name,
})
export const service: ResourceService<z.infer<typeof customer>, number> = customers.service
export const parts = [DataLayer, useResourceList] as const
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
      },
      include: ["src"],
    },
    "tsconfig.node.json": {
      extends: "./tsconfig.json",
      compilerOptions: { module: "NodeNext", moduleResolution: "NodeNext" },
    },
  })
  run(manager, ["install"], app)
  const imported = run("node", ["check.mjs"], app)
  if (!imported.includes("imports ok")) throw new Error(`check.mjs didn't finish\n${imported}`)
  const exec = manager === "npm" ? ["npx", "--no-install"] : manager === "pnpm" ? ["pnpm", "exec"] : ["bunx"]
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.json"], app)
  run(exec[0], [...exec.slice(1), "tsc", "-p", "tsconfig.node.json"], app)
  run(exec[0], [...exec.slice(1), "app-sdk", "routes", "--from", "@/resources", "--resource", "customers"], app)
  if (!existsSync(join(app, "src", "routes", "customers", "index.tsx"))) throw new Error("app-sdk routes wrote nothing")
  console.log(`@eskais/app-sdk package check passed with ${manager} in ${app}`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main()
