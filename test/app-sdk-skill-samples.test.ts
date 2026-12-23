import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join, posix, resolve } from "node:path"

import { afterAll, describe, expect, it } from "vitest"

const repo = resolve(import.meta.dirname, "..")
const skill = join(repo, "packages", "app-sdk", "skills", "eskais-app-sdk")
const samplesRoot = join(repo, "apps", "next-example", `.skill-samples-${String(process.pid)}`)

type Sample = { file: string; markdown: string; line: number; code: string }

const starter = join(repo, "registry", "blocks", "app-next-backend")
const starterRecipe = "references/starter-tenants.md"

const pathLine = /^\/\/ ([\w@()[\]./-]+\.tsx?)$/

function markdownFiles(): string[] {
  return readdirSync(skill, { recursive: true, encoding: "utf8" })
    .filter((relative) => relative.endsWith(".md"))
    .map((relative) => relative.replaceAll("\\", "/"))
    .toSorted()
}

function samplesOf(markdown: string): Sample[] {
  const lines = readFileSync(join(skill, markdown), "utf8").split(/\r?\n/)
  const samples: Sample[] = []
  let open: { language: string; line: number; body: string[] } | undefined
  for (const [index, text] of lines.entries()) {
    if (open === undefined) {
      const fence = /^```(ts|tsx)\s*$/.exec(text)
      if (fence) open = { language: fence[1]!, line: index + 2, body: [] }
      continue
    }
    if (text.startsWith("```")) {
      const named = pathLine.exec(open.body[0] ?? "")?.[1]
      const anonymous = `${posix.basename(markdown, ".md")}-${String(samples.length + 1)}.${open.language}`
      const path = named ?? posix.join("samples", posix.dirname(markdown), anonymous)
      const file = markdown === starterRecipe ? posix.join("starter", path) : path
      samples.push({ file, markdown, line: open.line, code: open.body.join("\n") })
      open = undefined
      continue
    }
    open.body.push(text)
  }
  return samples
}

const consumerStubs: Record<string, string> = {
  "stubs/react-router.ts": `type DataRouter = {
  state: { location: { pathname: string; search: string; hash: string } }
  subscribe(listener: (state: unknown) => void): () => void
  navigate(to: string, options?: { replace?: boolean }): Promise<void>
  createHref(location: URL): string
}
export declare function createBrowserRouter(routes: readonly unknown[]): DataRouter
`,
  "stubs/vite.ts": `type UserConfig = { plugins?: readonly unknown[]; server?: { proxy?: Record<string, string> } }
export declare function defineConfig(config: UserConfig): UserConfig
`,
  "stubs/vite-plugin-react.ts": `export default function react(): unknown {
  return undefined
}
`,
  "stubs/playwright-test.ts": `import type { Browser, Page } from "playwright"
export declare function test(
  name: string,
  body: (fixtures: { page: Page; browser: Browser; baseURL: string | undefined }) => Promise<void>,
): void
export declare function expect(locator: unknown): { toBeVisible(): Promise<void> }
`,
  "stubs/better-auth-react.ts": `type AuthUser = { id: string; name: string; email: string; role?: string | null }
type AuthSession = { user: AuthUser; session: { token: string; activeOrganizationId?: string | null } }
type AuthClient = {
  useSession(): { data: AuthSession | null; isPending: boolean; error: Error | null }
  signOut(): Promise<unknown>
  getSession(): Promise<{ data: AuthSession | null }>
}
export declare function createAuthClient(options?: { baseURL?: string; plugins?: readonly unknown[] }): AuthClient
`,
  "stubs/better-auth-plugins-access.ts": `type Statements = Record<string, readonly string[]>
type Role = {
  statements: Statements
  authorize(request: Record<string, string[]>): { success: boolean; error?: string | undefined }
}
export declare function createAccessControl<const S extends Statements>(statements: S): {
  newRole(statements: { [K in keyof S]?: S[K][number][] }): Role
}
`,
}

function compile(samples: Sample[]) {
  rmSync(samplesRoot, { recursive: true, force: true })
  cpSync(starter, join(samplesRoot, "starter"), { recursive: true })
  for (const sample of samples) {
    const target = join(samplesRoot, sample.file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, `${sample.code}\n`)
  }
  for (const [file, code] of Object.entries(consumerStubs)) {
    mkdirSync(dirname(join(samplesRoot, file)), { recursive: true })
    writeFileSync(join(samplesRoot, file), code)
  }
  const rootConfig = JSON.parse(readFileSync(join(repo, "tsconfig.json"), "utf8")) as {
    compilerOptions: { paths: Record<string, string[]> }
  }
  const paths = Object.fromEntries(
    Object.entries(rootConfig.compilerOptions.paths).map(([alias, targets]) => [
      alias,
      targets.map((target) => join(repo, target).replaceAll("\\", "/")),
    ]),
  )
  writeFileSync(
    join(samplesRoot, "tsconfig.json"),
    JSON.stringify({
      extends: join(repo, "tsconfig.json").replaceAll("\\", "/"),
      compilerOptions: {
        paths: {
          ...paths,
          "@/admin/*": ["./admin/*"],
          "@/api/*": ["./api/*"],
          "@/app/*": ["./app/*"],
          "better-auth/react": ["./stubs/better-auth-react.ts"],
          "better-auth/plugins/access": ["./stubs/better-auth-plugins-access.ts"],
          "react-router": ["./stubs/react-router.ts"],
          vite: ["./stubs/vite.ts"],
          "@vitejs/plugin-react": ["./stubs/vite-plugin-react.ts"],
          "@playwright/test": ["./stubs/playwright-test.ts"],
        },
      },
      include: ["**/*.ts", "**/*.tsx"],
      exclude: [],
    }),
  )
  const tsc = join(dirname(createRequire(join(repo, "package.json")).resolve("typescript/package.json")), "bin", "tsc")
  const result = spawnSync(process.execPath, [tsc, "-p", join(samplesRoot, "tsconfig.json"), "--pretty", "false"], {
    cwd: repo,
    encoding: "utf8",
  })
  return `${result.stdout}${result.stderr}`
}

function locate(diagnostics: string, samples: Sample[]): string[] {
  return diagnostics
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const at = /^(.+?)\((\d+),(\d+)\): (.*)$/.exec(line)
      if (!at) return line
      const file = at[1]!.replaceAll("\\", "/")
      const sample = samples.find((candidate) => file.endsWith(`${basename(samplesRoot)}/${candidate.file}`))
      if (!sample) return line
      return `${sample.markdown}:${String(sample.line + Number(at[2]) - 1)}: ${at[4]!}`
    })
}

afterAll(() => rmSync(samplesRoot, { recursive: true, force: true }))

describe("the eskais-app-sdk skill's samples", () => {
  const samples = markdownFiles().flatMap(samplesOf)

  it("has samples in every reference, each a complete module", () => {
    for (const markdown of markdownFiles().filter((file) => file.startsWith("references/")))
      expect(
        samples.some((sample) => sample.markdown === markdown),
        markdown,
      ).toBe(true)
    for (const sample of samples) expect(sample.code, `${sample.markdown}:${String(sample.line)}`).not.toMatch(/…/)
  })

  it("names each file once", () => {
    const files = samples.map((sample) => sample.file)
    expect(files.filter((file, index) => files.indexOf(file) !== index)).toEqual([])
  })

  it("type-checks against the package and the registry blocks", () => {
    expect(locate(compile(samples), samples)).toEqual([])
  }, 240_000)
})
