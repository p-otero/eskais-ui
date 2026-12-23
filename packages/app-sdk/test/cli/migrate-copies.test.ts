import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { blockFiles } from "../../src/cli/block-files.ts"
import { main } from "../../src/cli/cli.ts"
import { migrateApp } from "../../src/cli/migrate-app.ts"
import { migrateBlockImports } from "../../src/cli/migrate-block-imports.ts"
import { migrateNames } from "../../src/cli/migrate-names.ts"
import { migrateRules } from "../../src/cli/migrate-rules.ts"
import { passesFor } from "../../src/cli/migrate.ts"

const registryUi = resolve(import.meta.dirname, "..", "..", "..", "..", "registry", "ui")
const fixtureUi = resolve(import.meta.dirname, "..", "fixtures", "migrate-0.12", "components", "ui")
const projects: string[] = []
afterAll(() => {
  for (const project of projects) rmSync(project, { recursive: true, force: true })
})

function projectWith(files: Readonly<Record<string, string>>) {
  const project = mkdtempSync(join(tmpdir(), "app-sdk-migrate-"))
  projects.push(project)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(resolve(project, path, ".."), { recursive: true })
    writeFileSync(join(project, path), text)
  }
  return project
}

function migrated(project: string) {
  const lines: string[] = []
  void main(["migrate", "--check"], project, (line) => {
    lines.push(line)
  })
  return lines
}

describe("app-sdk migrate on copied blocks", () => {
  test("leaves every block 0.13 ships as it is: a copy added again is never listed", () => {
    const changed = Object.keys(blockFiles)
      .filter((name) => existsSync(join(registryUi, name)))
      .flatMap((name) => {
        const source = readFileSync(join(registryUi, name), "utf8")
        let text = source
        const notes: string[] = []
        for (const pass of passesFor(true)) {
          const result = pass(text)
          notes.push(...result.notes.map((note) => `${name}:${String(note.line)} ${note.message}`))
          text = result.source
        }
        return text === source ? notes : [`${name} rewritten`, ...notes]
      })
    expect(changed).toEqual([])
  })

  test("lists untouched 0.12 copies once, by item, without touching them, and a 0.12 nav-sign-in among them", () => {
    const signIn = readFileSync(resolve(fixtureUi, "..", "..", "..", "blocks-0.12", "nav-sign-in.tsx.txt"), "utf8")
    const project = projectWith({
      "components/ui/nav-sign-in.tsx": signIn,
      "components/ui/resource-row-actions.tsx": readFileSync(join(fixtureUi, "resource-row-actions.tsx"), "utf8"),
    })
    expect(migrated(project)).toEqual([
      "--check reads the names only: the rewrites tsc points at run when you migrate.",
      "2 files are 0.12 copies of App SDK blocks, untouched: add them again with `npx shadcn@4.23.0 add @eskais/nav-sign-in @eskais/resource-table --overwrite`, then migrate again.",
      "0 files to rewrite, 1 place to finish by hand.",
    ])
  })

  test("a file of the person's own with a block's name is no copy of it", () => {
    const own = `import { NavSignIn } from "@/components/ui/nav-sign-in"
import { auth } from "@/lib/auth"

export function SignInPage() {
  return (
    <main className="grid min-h-dvh place-items-center">
      <NavSignIn auth={auth} title="Welcome back" />
    </main>
  )
}
`
    const project = projectWith({ "examples/nav-sign-in.tsx": own })
    expect(migrated(project).join("\n")).not.toContain("0.12 cop")
  })

  test("lists the lines a person added to a 0.12 copy, to put back on the one added again", () => {
    const copy = readFileSync(join(fixtureUi, "resource-row-actions.tsx"), "utf8").trimEnd().split("\n")
    copy.push("// Our own: rows from the archive open read-only.", "export const archived = true")
    const project = projectWith({ "components/ui/resource-row-actions.tsx": `${copy.join("\n")}\n` })
    const lines: string[] = []
    void main(["migrate"], project, (line) => {
      lines.push(line)
    })
    const written = readFileSync(join(project, "components", "ui", "resource-row-actions.tsx"), "utf8").split("\n")
    const own = written.indexOf("export const archived = true")
    expect(lines.find((line) => line.startsWith("components/ui/resource-row-actions.tsx:1 "))).toContain(
      `edited: your lines ${String(own)}-${String(own + 1)}. Add it again with \`npx shadcn@4.23.0 add @eskais/resource-table --overwrite\` and make these edits again on it.`,
    )
  })

  test("lists a line a person changed and one they deleted in a 0.12 copy, against that file's own 0.12 lines", () => {
    const copy = readFileSync(resolve(fixtureUi, "..", "..", "..", "blocks-0.12", "resource-actions.tsx.txt"), "utf8")
      .replace('  size = "sm",\n', '  size = "default",\n')
      .replace('      variant={variant ?? "outline"}\n      size={size}\n', '      variant={variant ?? "outline"}\n')
    const project = projectWith({ "components/ui/resource-actions.tsx": copy })
    const lines: string[] = []
    void main(["migrate"], project, (line) => {
      lines.push(line)
    })
    const written = readFileSync(join(project, "components", "ui", "resource-actions.tsx"), "utf8").split("\n")
    const changed = written.indexOf('  size = "default",') + 1
    const before = written.indexOf('      variant={variant ?? "outline"}') + 1
    expect(lines.find((line) => line.startsWith("components/ui/resource-actions.tsx:1 "))).toContain(
      `edited: your line ${String(changed)}, 1 line of 0.12's you deleted after line ${String(before)}. Add it again with \`npx shadcn@4.23.0 add @eskais/resource-actions --overwrite\``,
    )
  })
})

const plain = (lines: readonly string[]) => lines.map((line) => line.replace(/ The migration renamed .*$/u, ""))

describe("app-sdk migrate run again before the blocks are added again", () => {
  test("lists the same edits on the same lines on every run, a deleted line included", () => {
    const fixture = resolve(fixtureUi, "..", "..")
    const project = mkdtempSync(join(resolve(fixture, ".."), ".migrate-again-"))
    projects.push(project)
    for (const file of ["tsconfig.json", "package.json"]) cpSync(join(fixture, file), join(project, file))
    const blocks = resolve(fixture, "..", "blocks-0.12")
    const history = readFileSync(join(blocks, "resource-history.tsx.txt"), "utf8").replace(/^.*newest first.*\n/mu, "")
    const actions = readFileSync(join(blocks, "resource-actions.tsx.txt"), "utf8").replace(
      '  size = "sm",\n',
      '  size = "default",\n',
    )
    mkdirSync(join(project, "components", "ui"), { recursive: true })
    writeFileSync(join(project, "components", "ui", "resource-history.tsx"), history)
    writeFileSync(join(project, "components", "ui", "resource-actions.tsx"), actions)
    const run = (...args: string[]) => {
      const lines: string[] = []
      void main(["migrate", ...args], project, (line) => {
        lines.push(line)
      })
      return lines.filter((line) => line.startsWith("components/ui/")).toSorted()
    }
    const first = run()
    expect(first.map((line) => line.split(" Add it again")[0])).toEqual([
      expect.stringMatching(
        /^components\/ui\/resource-actions\.tsx:1 a 0\.12 copy of @eskais\/resource-actions, edited: your line \d+\.$/u,
      ),
      expect.stringMatching(
        /^components\/ui\/resource-history\.tsx:1 a 0\.12 copy of @eskais\/resource-history, edited: 1 line of 0\.12's you deleted (?:at the top|after line \d+)\.$/u,
      ),
    ])
    expect(plain(run("--check"))).toEqual(plain(first))
    expect(plain(run())).toEqual(plain(first))
  }, 120_000)
})

describe("app-sdk migrate on copied blocks that don't import App SDK", () => {
  const blocks012 = resolve(fixtureUi, "..", "..", "..", "blocks-0.12")
  const menuItem012 = readFileSync(join(blocks012, "resource-action-menu-item.tsx.txt"), "utf8")
  const edited = menuItem012.replace('className="contents">', 'className="contents text-destructive">')
  const history012 = readFileSync(join(blocks012, "resource-history.tsx.txt"), "utf8")
  const primitive = readFileSync(join(registryUi, "resource-history-primitive.ts"), "utf8")
  const ownLine = "  // Ours: the history panel asks this first."
  const editedPrimitive = primitive.replace(
    "  gate(): string | undefined\n",
    `  gate(): string | undefined\n${ownLine}\n`,
  )

  test("lists a person's edit to a 0.12 copy that imports nothing from App SDK", () => {
    const project = projectWith({ "components/ui/resource-action-menu-item.tsx": edited })
    const line = edited.split("\n").findIndex((each) => each.includes("text-destructive")) + 1
    expect(migrated(project)).toContain(
      `components/ui/resource-action-menu-item.tsx:1 a 0.12 copy of @eskais/resource-actions, edited: your line ${String(line)}. Add it again with \`npx shadcn@4.23.0 add @eskais/resource-actions --overwrite\` and make these edits again on it.`,
    )
  })

  test("lists an edited primitive 0.13 kept as it was, since adding its item again overwrites it", () => {
    const project = projectWith({
      "components/ui/resource-history.tsx": history012,
      "components/ui/resource-history-primitive.ts": editedPrimitive,
    })
    const line = editedPrimitive.split("\n").indexOf(ownLine) + 1
    expect(migrated(project)).toContain(
      `components/ui/resource-history-primitive.ts:1 a 0.12 copy of @eskais/resource-history, edited: your line ${String(line)}. Add it again with \`npx shadcn@4.23.0 add @eskais/resource-history --overwrite\` and make these edits again on it.`,
    )
  })

  test("is done once the blocks are added again, the edits made again on them included", () => {
    const menuItem = readFileSync(join(registryUi, "resource-action-menu-item.tsx"), "utf8")
    const project = projectWith({
      "components/ui/resource-action-menu-item.tsx": menuItem.replace(
        'className="contents"',
        'className="contents text-destructive"',
      ),
      "components/ui/resource-history.tsx": readFileSync(join(registryUi, "resource-history.tsx"), "utf8"),
      "components/ui/resource-history-primitive.ts": editedPrimitive,
    })
    expect(migrated(project).at(-1)).toBe("0 files to rewrite, 0 places to finish by hand.")
  })
})

describe("app-sdk migrate on what 0.12 code called", () => {
  test("runActionNow and runsAtOnce from 0.12's resource-actions block come from the package, notifying as before", () => {
    const source = [
      'import { ResourceActionButton, runActionNow, runsAtOnce } from "@/components/ui/resource-actions"',
      "export const go = (client, action, target, layer, done) =>",
      "  runsAtOnce(action) ? runActionNow(client, action, target, layer, (result) => done(result)) : ResourceActionButton",
      "export const now = (client, action, target, layer) => runActionNow(client, action, target, { ...layer, a: 1 })",
    ].join("\n")
    expect(migrateBlockImports(source).source).toBe(
      [
        'import { ResourceActionButton, showNotice } from "@/components/ui/resource-actions"',
        'import { runActionNow, runsAtOnce } from "@eskais/app-sdk/react"',
        "export const go = (client, action, target, layer, done) =>",
        "  runsAtOnce(action) ? runActionNow(client, action, target, layer, showNotice, (result) => done(result)) : ResourceActionButton",
        "export const now = (client, action, target, layer) => runActionNow(client, action, target, { ...layer, a: 1 }, showNotice)",
      ].join("\n"),
    )
  })

  test("runActionNow takes the action, then what it acts on, the layer and its notice in one object", () => {
    const source = [
      'import { ActionTargetKind } from "@eskais/app-sdk"',
      'import { runActionNow } from "@/components/ui/resource-actions"',
      "export const now = (client, layer, order, done) =>",
      "  runActionNow(client, markPaid, { kind: ActionTargetKind.row, row: order }, layer, (result) => done(result))",
      "export const all = (client, layer) => runActionNow(client, sync, undefined, layer)",
    ].join("\n")
    let text = source
    for (const pass of passesFor(true)) text = pass(text).source
    expect(text).toBe(
      [
        'import { showNotice } from "@/components/ui/resource-actions"',
        'import { runActionNow } from "@eskais/app-sdk/react"',
        "export const now = (client, layer, order, done) =>",
        "  runActionNow(markPaid, { on: order, client, layer, notify: showNotice, onSuccess: (result) => done(result) })",
        "export const all = (client, layer) => runActionNow(sync, { client, layer, notify: showNotice })",
      ].join("\n"),
    )
  })

  test("firstRefusal becomes combine over decisions", () => {
    const source = [
      'import { firstRefusal, toAllowed } from "@eskais/app-sdk"',
      'export const f = firstRefusal(true, { allowed: false, reason: "x" }, toAllowed(ok, "no"))',
    ].join("\n")
    expect(migrateNames(source).source).toBe(
      [
        'import { combine, toDecision } from "@eskais/app-sdk"',
        'export const f = combine(toDecision(true, ""), toDecision({ allowed: false, reason: "x" }, ""), toDecision(ok, "no"))',
      ].join("\n"),
    )
  })

  test("lists a lookup with no locale, which 0.13 may not find in English", () => {
    const source = 'import { lookup } from "@eskais/app-sdk"\nexport const w = lookup(undefined, "save")\n'
    const [only] = migrateNames(source).notes
    expect(only?.line).toBe(2)
    expect(only?.message).toContain("Pass the locale")
  })

  test("names an action's capabilities, and leaves a readOnlyService's, which 0.13 still reads", () => {
    const source = [
      'import { defineAction, defineCapability, readOnlyService } from "@eskais/app-sdk"',
      "export const ro = readOnlyService({ capabilities: {}, list })",
      "export const a = defineAction({ id: 'a', capabilities: [open], run })",
    ].join("\n")
    expect(
      migrateRules(source)
        .notes.filter((note) => note.message.includes("capabilities"))
        .map((note) => note.line),
    ).toEqual([3])
  })

  test("declares the app once beside the DataLayer, unless it reads what the render holds, and lists session and approvals", () => {
    const module = [
      'import { DataLayer } from "@eskais/app-sdk/react"',
      'import { approvals, audit } from "./shape"',
      "const session = createSession()",
      "export function Providers({ children }) {",
      "  return <DataLayer session={session} approvals={approvals} audit={audit}>{children}</DataLayer>",
      "}",
    ].join("\n")
    const declared = migrateApp(module)
    expect(declared.source).toBe(
      [
        'import { DataLayer } from "@eskais/app-sdk/react"',
        'import { approvals, audit } from "./shape"',
        'import { defineApp } from "@eskais/app-sdk"',
        "const session = createSession()",
        "const app = defineApp({ audit: audit })",
        "",
        "export function Providers({ children }) {",
        "  return <DataLayer session={session} approvals={approvals} app={app}>{children}</DataLayer>",
        "}",
      ].join("\n"),
    )
    expect(declared.notes.map((note) => note.line)).toEqual([5, 5])
    expect(declared.notes.map((note) => note.message).join("\n")).toMatch(
      /session is gone: pass the signed-in person as `user`[\s\S]*approvals are the backend's now/u,
    )
    const rendered = [
      'import { DataLayer } from "@eskais/app-sdk/react"',
      "export function Providers({ user, children }) {",
      "  const audit = useMemo(() => auditOf(user), [user])",
      "  return <DataLayer audit={audit}>{children}</DataLayer>",
      "}",
    ].join("\n")
    const { source, notes } = migrateApp(rendered)
    expect(source).toContain("<DataLayer app={defineApp({ audit: audit })}>")
    expect(notes.map((note) => note.line)).toEqual([4])
    expect(notes[0]?.message).toContain("module scope")
  })
})
