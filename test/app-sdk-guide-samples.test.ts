import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

import * as sdk from "@eskais/app-sdk"
import * as react from "@eskais/app-sdk/react"
import { afterAll, describe, expect, it } from "vitest"

const repo = join(import.meta.dirname, "..")
const guides = join(repo, "apps", "site", "src", "guides")
const samplesRoot = join(repo, "apps", "next-example", `.guide-samples-${String(process.pid)}`)

type Sample = { file: string; from: string; code: string }

function sampleModules(): string[] {
  const own = join(guides, "app-sdk")
  return [
    ...readdirSync(guides)
      .filter((name) => /^app-sdk.*samples\.ts$/.test(name))
      .map((name) => join(guides, name)),
    ...readdirSync(own)
      .filter((name) => name.endsWith("samples.ts"))
      .map((name) => join(own, name)),
    ...readdirSync(join(own, "examples")).map((name) => join(own, "examples", name)),
    join(repo, "apps", "site", "src", "landing", "app-sdk-samples.ts"),
  ].toSorted()
}

function collect(value: unknown, path: string, into: Sample[]) {
  if (typeof value === "string") {
    if (value.includes("\n") && /[({]/.test(value))
      into.push({ file: `${path.replaceAll(/[^\w-]/g, "-")}.tsx`, from: path, code: value })
    return
  }
  if (Array.isArray(value)) value.forEach((each, index) => collect(each, `${path}[${String(index)}]`, into))
  else if (typeof value === "object" && value !== null)
    for (const [key, each] of Object.entries(value)) collect(each, `${path}.${key}`, into)
}

async function samples(): Promise<Sample[]> {
  const found: Sample[] = []
  for (const module of sampleModules()) {
    const exported: Record<string, unknown> = await import(pathToFileURL(module).href)
    for (const [name, value] of Object.entries(exported)) collect(value, `${basename(module, ".ts")}.${name}`, found)
  }
  return found
}

function registryExports(): Map<string, string> {
  const ui = join(repo, "registry", "ui")
  const names = new Map<string, string>()
  for (const file of readdirSync(ui).filter((name) => /\.tsx?$/.test(name))) {
    const text = readFileSync(join(ui, file), "utf8")
    const module = file.replace(/\.tsx?$/, "")
    for (const match of text.matchAll(/^export\s*\{([^}]*)\}/gm))
      for (const part of match[1]!.split(",")) {
        const name = part
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)
          .at(-1)
        if (name && !names.has(name)) names.set(name, module)
      }
    for (const match of text.matchAll(/^export\s+(?:function|const)\s+([\w$]+)/gm))
      if (!names.has(match[1]!)) names.set(match[1]!, module)
  }
  return names
}

const tsc = join(dirname(createRequire(join(repo, "package.json")).resolve("typescript/package.json")), "bin", "tsc")

function check(): string {
  const result = spawnSync(process.execPath, [tsc, "-p", join(samplesRoot, "tsconfig.json"), "--pretty", "false"], {
    cwd: repo,
    encoding: "utf8",
  })
  return `${result.stdout}${result.stderr}`
}

type Diagnostic = { file: string; line: number; code: number; message: string }

const probe = "types-probe.ts"

// Spec: a type isn't a value of the module, so whether App SDK exports one is asked of the compiler.
function sdkTypes(names: readonly string[]): Map<string, string> {
  const entries = ["@eskais/app-sdk", "@eskais/app-sdk/react"]
  writeFileSync(
    join(samplesRoot, probe),
    entries
      .map(
        (entry, index) =>
          `import type { ${names.map((name) => `${name} as T${String(index)}_${name}`).join(", ")} } from "${entry}"`,
      )
      .join("\n"),
  )
  const output = check()
  rmSync(join(samplesRoot, probe))
  const found = new Map<string, string>()
  entries.forEach((entry, index) => {
    for (const name of names) {
      const line = index + 1
      const missing = diagnostics(output).some(
        (diagnostic) =>
          diagnostic.file === probe && diagnostic.line === line && diagnostic.message.includes(`'${name}'`),
      )
      if (!missing && !found.has(name)) found.set(name, entry)
    }
  })
  return found
}

function diagnostics(output: string): Diagnostic[] {
  return [...output.matchAll(/^(.+?)\((\d+),\d+\): error TS(\d+): (.*)$/gm)].map((match) => ({
    file: basename(match[1]!),
    line: Number(match[2]),
    code: Number(match[3]),
    message: match[4]!,
  }))
}

// Spec: a snippet that isn't a module (a JSON file, a command, one option out of an object) doesn't parse, and is
// read by a person only.
const isSyntax = (diagnostic: Diagnostic) =>
  (diagnostic.code >= 1000 && diagnostic.code < 2000) || diagnostic.code === 17008 || diagnostic.code === 2657

const missingName =
  /^(?:Cannot find name|No value exists in scope for the shorthand property|Cannot find namespace) '([\w$]+)'/

// Spec: what says a snippet calls App SDK or a block in a way it doesn't take: an option or a member it doesn't have,
// an export it doesn't make, the wrong count of arguments, a prop a block requires.
const apiCodes = new Set([2305, 2315, 2353, 2551, 2554, 2559, 2561, 2724, 2741, 2769])
const ownTypes = /on type '(?:Location|ImportMeta|Window|string|number|\{\})'/

const isApi = (diagnostic: Diagnostic) =>
  apiCodes.has(diagnostic.code) || (diagnostic.code === 2339 && !ownTypes.test(diagnostic.message))

// Spec: a rule infers the row and input from its action, and an action or workflow its row from the resource, so an
// action or resource of any type stands for one the snippet names.
const ruleCall = /\b(?:allow|deny|approve)\(\s*([\w$]+)\s*,\s*\{/g

function standIn(name: string, code: string): string {
  if ([...code.matchAll(ruleCall)].some((match) => match[1] === name))
    return `declare const ${name}: import("@eskais/app-sdk").Action<any, any, any>`
  if (new RegExp(`\\bresource: ${name}\\b`).test(code))
    return `declare const ${name}: import("@eskais/app-sdk").Resource<any, any, any, any>`
  return `declare const ${name}: any${/^[A-Z]/.test(name) ? `; type ${name} = any` : ""}`
}

afterAll(() => rmSync(samplesRoot, { recursive: true, force: true }))

describe("the App SDK samples of the guides and the landing", () => {
  it("call App SDK and the blocks as they are", async () => {
    const found = await samples()
    expect(found.length).toBeGreaterThan(150)
    mkdirSync(samplesRoot, { recursive: true })
    writeFileSync(
      join(samplesRoot, "tsconfig.json"),
      JSON.stringify({
        extends: "../tsconfig.json",
        compilerOptions: {
          moduleDetection: "force",
          noUnusedLocals: false,
          noUnusedParameters: false,
          noImplicitAny: false,
          incremental: false,
          plugins: [],
        },
        include: ["*.tsx", "*.ts"],
      }),
    )
    for (const sample of found) writeFileSync(join(samplesRoot, sample.file), sample.code)
    const fragments = new Set(
      diagnostics(check())
        .filter(isSyntax)
        .map((diagnostic) => diagnostic.file),
    )
    for (const file of fragments) rmSync(join(samplesRoot, file))
    const modules = registryExports()
    // Spec: a snippet names what it uses without importing it: App SDK's and the blocks' names are imported, and every
    // other name (the reader's resources and rows) is a stand-in of any type.
    for (let round = 0; round < 4; round += 1) {
      const missing = new Map<string, Set<string>>()
      for (const diagnostic of diagnostics(check())) {
        const name = missingName.exec(diagnostic.message)?.[1]
        if (name !== undefined) missing.set(diagnostic.file, (missing.get(diagnostic.file) ?? new Set()).add(name))
      }
      if (missing.size === 0) break
      const unknown = [...new Set([...missing.values()].flatMap((names) => [...names]))].filter(
        (name) => /^[A-Z]/.test(name) && !(name in sdk) && !(name in react),
      )
      const types = unknown.length === 0 ? new Map<string, string>() : sdkTypes(unknown)
      for (const [file, names] of missing) {
        const code = readFileSync(join(samplesRoot, file), "utf8")
        const imports: string[] = []
        const standIns: string[] = []
        for (const name of names) {
          if (name in sdk) imports.push(`import { ${name} } from "@eskais/app-sdk"`)
          else if (name in react) imports.push(`import { ${name} } from "@eskais/app-sdk/react"`)
          else if (types.has(name)) imports.push(`import type { ${name} } from "${types.get(name)!}"`)
          else if (/^(?:[A-Z]|use[A-Z])/.test(name) && modules.has(name))
            imports.push(`import { ${name} } from "@/components/ui/${modules.get(name)!}"`)
          else if (name === "z") imports.push('import { z } from "zod"')
          else standIns.push(standIn(name, code))
        }
        writeFileSync(join(samplesRoot, file), `${imports.join("\n")}\n${code}\n${standIns.join("\n")}\n`)
      }
    }
    const left = diagnostics(check())
      .filter(isApi)
      .map((diagnostic) => {
        const sample = found.find((each) => each.file === diagnostic.file)
        return `${sample?.from ?? diagnostic.file}: ${diagnostic.message}`
      })
    expect(left).toEqual([])
    expect(fragments.size).toBeLessThan(found.length / 3)
  }, 120_000)
})
