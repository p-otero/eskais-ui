import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { afterAll, describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { migrateApp } from "../../src/cli/migrate-app.ts"
import { migrateRules } from "../../src/cli/migrate-rules.ts"
import { migrateNames } from "../../src/cli/migrate-names.ts"
import { migrateTypes, projectTsc, typeErrors } from "../../src/cli/migrate-types.ts"
import { lineIn } from "../../src/cli/migrate-source.ts"

const fixture = resolve(import.meta.dirname, "..", "fixtures", "migrate-0.12")
const registryUi = resolve(import.meta.dirname, "..", "..", "..", "..", "registry", "ui")
const copies: string[] = []
afterAll(() => {
  for (const copy of copies) rmSync(copy, { recursive: true, force: true })
})

// Spec: the copy sits beside the fixture, so its tsconfig's relative `paths` reach the package and the registry.
function copyOfFixture() {
  const copy = mkdtempSync(join(resolve(fixture, ".."), ".migrate-"))
  cpSync(fixture, copy, { recursive: true, filter: (path) => path !== join(fixture, "review") })
  copies.push(copy)
  return copy
}

const noticesPage = (from: string) =>
  [`import { FeedbackRegion } from "${from}"`, "", "export const Notices = () => <FeedbackRegion />"].join("\n")

const oldNames =
  /\b(?:Allowed|refusalReason|isRefusal|refuse|toAllowed|firstRefusal|AppActionRefusedError|unavailableError|expectAgent\w+|AgentRefusalKind|runVisualMatrix|appearanceVariants|fsBaselines)\b/u

describe("app-sdk migrate", () => {
  test("rewrites a 0.12 app and its test into 0.13 that type-checks once its blocks are added again, and lists the rest", () => {
    const project = copyOfFixture()
    const blocks = ["nav-screen.tsx", "resource-action-agent.tsx", "resource-row-actions.tsx"]
    const copied = blocks.map((file) => readFileSync(join(project, "components", "ui", file), "utf8"))
    writeFileSync(
      join(project, "components", "ui", "fields.ts"),
      'export { data, numberField as number, textField as text } from "@eskais/app-sdk"\n',
    )
    const lines: string[] = []
    expect(main(["migrate"], project, (line) => lines.push(line))).toBe(1)
    expect(lines.at(-1)).toBe("7 files rewritten, 18 places to finish by hand.")
    expect(lines.filter((line) => /add (?:it|them) again/iu.test(line))).toEqual([
      "3 files are 0.12 copies of App SDK blocks, untouched: add them again with `npx shadcn@4.23.0 add @eskais/nav-screen @eskais/resource-actions @eskais/resource-table --overwrite`, then migrate again.",
    ])
    expect(blocks.map((file) => readFileSync(join(project, "components", "ui", file), "utf8"))).toEqual(copied)
    const at = (prefix: string) => {
      const found = lines.find((line) => line.startsWith(prefix))
      const [file = "", line = ""] = found?.split(" ")[0]?.split(":") ?? []
      return readFileSync(join(project, file), "utf8").split("\n")[Number(line) - 1] ?? ""
    }
    expect(at("src/refusals.ts:")).toContain("DecisionKind.needsApproval")
    expect(at("src/orders.tsx:84 ")).toContain("refund.execute(")
    expect(lines.some((line) => line.startsWith("components/ui/"))).toBe(false)
    for (const file of blocks) cpSync(join(registryUi, file), join(project, "components", "ui", file))
    const again: string[] = []
    expect(main(["migrate"], project, (line) => again.push(line))).toBe(1)
    expect(again.at(-1)).toBe("0 files rewritten, 14 places to finish by hand.")
    const refusals = readFileSync(join(project, "src", "refusals.ts"), "utf8")
    expect(refusals).toContain(
      "export const open = (answer: unknown) => (decisionOf(answer)?.kind ?? DecisionKind.allowed) === DecisionKind.allowed",
    )
    expect(refusals).toContain(
      "export const waiting = (error: unknown) => decisionOf(error)?.kind === DecisionKind.needsApproval",
    )
    expect(refusals).toContain("export const spaced = (answer: unknown) => (decisionOf(answer)?.kind ??")
    expect(refusals).toContain("type DecisionAnswer as Answer")
    expect(lines.some((line) => line.startsWith("src/refusals.ts:6 ") && line.includes("ActionFailure.pending"))).toBe(
      true,
    )
    const steps = readFileSync(join(project, "src", "agent-steps.test.ts"), "utf8")
    expect(steps).toContain('import { expect, test } from "vitest"')
    expect(steps).toContain(".error)).toMatchObject({ kind: DecisionKind.denied })")
    const read = (path: string) => readFileSync(join(project, path), "utf8")
    for (const file of ["src/orders.tsx", "src/orders.test.tsx"]) {
      expect(read(file)).not.toMatch(oldNames)
    }
    expect(read("src/orders.tsx").replaceAll(/\s+/gu, " ")).toContain(
      "title: (row) => row.status, fields: { id: number(), status: text(), total: number({ required: true }), }",
    )
    expect(read("src/providers.tsx")).toContain("<DataLayer session={session} approvals={approvals}>")
    expect(lines.filter((line) => line.startsWith("src/providers.tsx:")).map((line) => line.split(" ")[0])).toEqual([
      "src/providers.tsx:6",
      "src/providers.tsx:10",
      "src/providers.tsx:10",
    ])
    expect(read("src/orders.node.test.ts")).toContain("createAppTest(defineApp())")
    expect(lines.some((line) => line.startsWith("src/orders.node.test.ts:8 ") && line.includes("`user`"))).toBe(true)
    expect(read("src/orders.node.test.ts")).toContain('import { createAppTest } from "@eskais/app-sdk/testing"')
    expect(read("src/orders.node.test.ts")).not.toContain("createSession")
    const orders = read("src/orders.tsx")
    expect(orders).toContain(".kind === DecisionKind.allowed")
    expect(orders).toContain("onClick={() => void state.run()}")
    expect(orders).toContain("useActionForm(refund, { on: order, onSuccess: () => undefined })")
    expect(lines.some((line) => line.startsWith("src/orders.tsx:") && line.includes("app.as(user).run"))).toBe(true)
    expect(lines.some((line) => line.startsWith("src/orders.tsx:") && line.includes("WritableService"))).toBe(true)
    expect(orders).toContain("error instanceof ActionRefusedError ? error.decision.reason : undefined")
    expect(read("src/visual.ts")).toContain('appearance: { dark: [false, true], densities: [null, "compact"] }')
    expect(read("src/visual.ts")).toContain('baselines: "e2e/__snapshots__"')
    expect(read("src/visual.ts")).toContain("visualMatrix({ ...(options), assert: false })")
    expect(orders).toContain("disabled={state.decision.kind !== DecisionKind.allowed}")
    expect(orders).toContain('combine(toDecision(own, ""), toDecision(order.total < 500')
    expect(read("src/orders.test.tsx")).toContain(
      'toMatchObject({ kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: expect.stringContaining("isn\'t paid") })',
    )
    expect(read("src/commands.ts")).toContain("export const words = reindex.palette.keywords")
    expect(lines.filter((line) => line.startsWith("src/commands.ts:")).length).toBe(3)
    const tsc = projectTsc(project)
    expect(tsc).toBeDefined()
    // Spec: what's left is listed: an action's `execute`, which runs through the app, a write on a service whose writes
    // are now optional, a command's check and run, a `can` and a session of 0.12's shape, and the DataLayer's session
    // and approvals, which have no place in 0.13.
    expect(
      new Set(typeErrors(tsc ?? "", project).map((error) => relative(project, error.file).replaceAll("\\", "/"))),
    ).toEqual(new Set(["src/orders.tsx", "src/commands.ts", "src/providers.tsx"]))
    const unlisted = typeErrors(tsc ?? "", project)
      .map((error) => {
        const file = relative(project, error.file).replaceAll("\\", "/")
        const name = /member (?:named )?'(\w+)'/u.exec(error.message)?.[1] ?? "\0"
        const noted = lines.some(
          (line) =>
            line.startsWith(`${file}:${String(error.line)} `) || (line.startsWith(`${file}:`) && line.includes(name)),
        )
        return noted ? undefined : `${file}:${String(error.line)}`
      })
      .filter((place) => place !== undefined)
    expect(unlisted).toEqual([])
    expect(lines.find((line) => line.startsWith("src/orders.tsx:43 "))).toContain("DecisionAnswer")
  }, 240_000)

  test("--check writes nothing and answers 1 while a file would change", () => {
    const lines: string[] = []
    const before = readFileSync(join(fixture, "src", "orders.tsx"), "utf8")
    expect(main(["migrate", "--check"], fixture, (line) => lines.push(line))).toBe(1)
    expect(lines).toContain("would rewrite src/orders.tsx")
    expect(readFileSync(join(fixture, "src", "orders.tsx"), "utf8")).toBe(before)
  })

  test("keeps an app's own ActionRefusedError apart, negates a refusal check and lists what it can't rewrite", () => {
    const source = [
      'import { AppActionRefusedError, isRefusal, agentApprovalGate } from "@eskais/app-sdk/testing"',
      'import { ActionRefusedError } from "@/lib/action-refusal"',
      "const gate = agentApprovalGate()",
      "export const mine = (error: unknown) => error instanceof ActionRefusedError || error instanceof AppActionRefusedError",
      "export const open = (answer: unknown) => !isRefusal(answer)",
    ].join("\n")
    const { source: migrated, notes } = migrateNames(source)
    expect(migrated).toContain(
      'import { ActionRefusedError as AppActionRefusedError, DecisionKind } from "@eskais/app-sdk"',
    )
    expect(migrated).toContain("error instanceof ActionRefusedError || error instanceof AppActionRefusedError")
    expect(migrated).toContain("answer.kind === DecisionKind.allowed")
    expect(notes).toEqual([{ line: 3, message: expect.stringContaining("agentApprovalGate is gone") as unknown }])
  })

  test("says where FeedbackRegion went, and leaves the registry's alone", () => {
    const old = noticesPage("@eskais/app-sdk/react")
    const { source: migrated, notes } = migrateNames(old)
    expect(migrated).toBe(old)
    expect(notes).toEqual([{ line: 3, message: expect.stringContaining("`useFeedback()`") as unknown }])
    expect(migrateNames(noticesPage("@/components/ui/resource-feedback")).notes).toEqual([])
  })

  test("lists a DataLayer's session, approvals or languages: a spread, the languages", () => {
    const source = [
      'import { DataLayer } from "@eskais/app-sdk/react"',
      "export const Layer = () => (",
      "  <DataLayer {...(approvals ? { approvals } : {})} locales={appLocales}>",
      "    {children}",
      "  </DataLayer>",
      ")",
    ].join("\n")
    const { source: migrated, notes } = migrateApp(source)
    expect(migrated).toBe(source)
    expect(notes.map((entry) => entry.line)).toEqual([3, 3])
    expect(notes.map((entry) => entry.message).join("\n")).toMatch(
      /spread props[\s\S]*`session` is `user`; approvals are the backend's[\s\S]*locales: give defineApp/u,
    )
  })

  test("lists a createSession token, which goes to defineApp in the browser and app.as on a server", () => {
    const source = [
      'import { createSession } from "@eskais/app-sdk"',
      "export const session = createSession({",
      "  user,",
      "  token: () => auth.getToken(),",
      "})",
    ].join("\n")
    const { source: migrated, notes } = migrateApp(source)
    expect(migrated).toBe(source)
    expect(notes).toEqual([
      {
        line: 4,
        message: expect.stringMatching(/defineApp\(\{ token \}\)[\s\S]*app\.as\(user, \{ token \}\)/u) as unknown,
      },
    ])
  })

  test("lists the Register augmentation, which now takes the permission names and the user", () => {
    const source = [
      'import { definePermissions } from "@eskais/app-sdk"',
      "export const permissions = definePermissions({ operations: Op, uses: {} })",
      'declare module "@eskais/app-sdk" {',
      "  interface Register {",
      "    permissions: typeof permissions",
      "  }",
      "}",
    ].join("\n")
    const { source: migrated, notes } = migrateApp(source)
    expect(migrated).toBe(source)
    expect(notes.map((entry) => entry.line)).toEqual([3])
    expect(notes[0]?.message).toMatch(/`Register` now takes `permissions: typeof Permission`/u)
  })

  test("lists a defineApprovals, with or without rules: approvals are the backend's", () => {
    for (const source of [
      [
        'import { defineApprovals, memoryApprovalStore } from "@eskais/app-sdk"',
        "export const kept = defineApprovals({ rules: [], store: memoryApprovalStore(), expiresIn: 60_000 })",
      ].join("\n"),
      [
        'import { defineApprovals } from "@eskais/app-sdk"',
        "export const approvals = defineApprovals({ rules: [{ actions: [refund], when: ({ agent }) => agent }] })",
      ].join("\n"),
    ]) {
      const { source: migrated, notes } = migrateRules(source)
      expect(migrated).toBe(source)
      expect(notes.map((entry) => entry.line)).toEqual([2])
      expect(notes[0]?.message).toMatch(/defineApprovals is gone[\s\S]*ActionFailure\.pending/u)
    }
  })

  test("lists a Reach still read after the rewrite, and the Effects type", () => {
    const source = [
      'import { Reach, type Effects } from "@eskais/app-sdk"',
      "export const kind: Effects = { reach: Reach.local }",
    ].join("\n")
    const { notes } = migrateRules(source)
    expect(notes.map((entry) => entry.message)).toEqual([
      expect.stringMatching(/^Reach is gone[\s\S]*AgentPolicy\.never/u),
      expect.stringMatching(/^Effects is gone/u),
    ])
  })

  test("moves an action's resource to defineAction's first argument, and lists its run and requires", () => {
    const source = [
      'import { defineAction, defineBulkAction } from "@eskais/app-sdk"',
      "export const refund = defineAction<Order>({ id: 'refund', resource: orders, requires: 'orders.refund', run })",
      "export const many = defineBulkAction({ id: 'many', resource: orders, each: (row) => api.x(row) })",
    ].join("\n")
    const { source: migrated, notes } = migrateRules(source)
    expect(migrated).toBe(
      [
        'import { defineAction, defineBulkAction } from "@eskais/app-sdk"',
        "export const refund = defineAction<Order>(orders, { id: 'refund', requires: 'orders.refund', run })",
        "export const many = defineBulkAction(orders, { id: 'many', each: (row) => api.x(row) })",
      ].join("\n"),
    )
    expect(notes.map((entry) => entry.line)).toEqual([2, 2])
    expect(notes.map((entry) => entry.message).join("\n")).toMatch(
      /get the row first now[\s\S]*`requires` and `visible` are gone/u,
    )
  })

  test("ResourceScreen's constants are ScreenKind's", () => {
    const { source, notes } = migrateNames(
      'import { ResourceScreen } from "@eskais/app-sdk"\nexport const isNew = (at: ResourceScreen) => at === ResourceScreen.create\n',
    )
    expect(source).toBe(
      'import { ScreenKind } from "@eskais/app-sdk"\nexport const isNew = (at: ScreenKind) => at === ScreenKind.create\n',
    )
    expect(notes).toEqual([])
  })

  test("exits with 0 once nothing is left, whether it rewrote something or not", () => {
    const project = mkdtempSync(join(resolve(fixture, ".."), ".migrate-"))
    copies.push(project)
    writeFileSync(
      join(project, "at.ts"),
      'import type { Allowed } from "@eskais/app-sdk"\nexport type Answer = Allowed\n',
    )
    expect(main(["migrate"], project, () => undefined)).toBe(0)
    expect(readFileSync(join(project, "at.ts"), "utf8")).toContain("DecisionAnswer")
    expect(main(["migrate"], project, () => undefined)).toBe(0)
  })

  test("a schema kept on purpose counts until its comment is answered, also in a file without App SDK", () => {
    const project = mkdtempSync(join(resolve(fixture, ".."), ".migrate-"))
    copies.push(project)
    const schemas = join(project, "schemas.ts")
    writeFileSync(
      schemas,
      'import { z } from "zod"\n\nexport const order = z.object({ id: z.number(), code: z.string() })\n',
    )
    writeFileSync(
      join(project, "orders.ts"),
      `import type { z } from "zod"
import { defineResource, restService } from "@eskais/app-sdk"

import { order } from "./schemas"

const checked = (schema: { parse(raw: unknown): unknown }) =>
  restService<z.infer<typeof order>, number>("/api/orders", { read: (raw) => ({ items: [schema.parse(raw) as never] }) })
export const orders = defineResource<z.infer<typeof order>>()({
  key: "orders",
  schema: order,
  service: checked(order),
  columns: [{ key: "code" }],
})
`,
    )
    mkdirSync(join(project, "components", "ui"), { recursive: true })
    writeFileSync(join(project, "components.json"), '{ "aliases": { "ui": "./components/ui" } }')
    writeFileSync(
      join(project, "components", "ui", "fields.ts"),
      'export { data, numberField as number, textField as text } from "@eskais/app-sdk"\n',
    )
    const run = () => {
      const lines: string[] = []
      return { code: main(["migrate"], project, (line) => lines.push(line)), said: lines.join("\n") }
    }
    expect(run()).toEqual({ code: 1, said: expect.stringContaining("1 place to finish by hand") as unknown })
    expect(run()).toEqual({ code: 1, said: expect.stringMatching(/schemas\.ts:3 `order` isn't/u) as unknown })
    const marked = readFileSync(schemas, "utf8")
    writeFileSync(schemas, marked.replace(/^(\/\/ TODO.*)$/mu, "$1\n// migrate: kept, the backend is another team's"))
    const answered = run()
    expect(answered.said).toContain("0 places to finish by hand")
    expect(answered.said).toContain("1 place stays as you answered")
    expect(answered.code).toBe(0)
  })

  test("lists apart a line's rule that can start to apply, which isn't left to finish", () => {
    const project = mkdtempSync(join(resolve(fixture, ".."), ".migrate-"))
    copies.push(project)
    writeFileSync(
      join(project, "orders.ts"),
      `import { z } from "zod"
import { defineResource, embeds, restService } from "@eskais/app-sdk"

const order = z.object({ id: z.number(), code: z.string(), lines: z.array(z.object({ price: z.number() })) })
export const orders = defineResource<z.infer<typeof order>>()({
  key: "orders",
  schema: order,
  service: restService("/api/orders"),
  relations: { lines: embeds(order.shape.lines) },
  fields: [{ key: "code" }, { key: "lines", fields: [{ key: "price", readOnly: (row) => row?.code === "" }] }],
})
`,
    )
    const lines: string[] = []
    expect(main(["migrate"], project, (line) => lines.push(line))).toBe(1)
    // Spec: the one place is the registry's fields, which this project lacks.
    expect(lines).toContain("1 file rewritten, 1 place to finish by hand.")
    expect(lines.at(-2)).toMatch(/^1 rule to look at/u)
    expect(lines.at(-1)).toMatch(/^ {2}orders\.ts:\d+ 0\.12 never gave a line's rule the record/u)
  })

  test("lists an action's preview and the names that read it, which are gone", () => {
    const source = [
      'import { defineAction, type ActionPreview } from "@eskais/app-sdk"',
      'import { useActionPreview } from "@eskais/app-sdk/react"',
      "export const refund = defineAction(orders, { id: 'refund', preview: (row) => api.dry(row), run })",
      "const shown: ActionPreview | undefined = useActionPreview(refund).preview",
    ].join("\n")
    const { source: migrated, notes } = migrateRules(source)
    expect(migrated).toBe(source)
    expect(notes.filter((entry) => entry.message.includes("no longer previews")).map((entry) => entry.line)).toEqual([
      3, 4, 4,
    ])
  })

  test("lists defineAction's type arguments where 0.13 moved them, and a `can` of 0.12's shape, on their lines", () => {
    const source = [
      'import { defineAction } from "@eskais/app-sdk"',
      "export const refund = defineAction<Order, undefined, Order>({",
      "  id: 'refund',",
      "  can: (order) => order === undefined || order.can.refund.allowed,",
      "  run: (target) => api.refund(target),",
      "})",
      "export const all = defineAction<undefined, undefined, Blob>({ id: 'all', run: () => api.all() })",
      "export const kept = defineAction<Order>({ id: 'kept', resource: orders, can: ({ row }) => row.open })",
    ].join("\n")
    const { notes } = migrateRules(source)
    expect(notes.map((entry) => entry.line)).toEqual([2, 4, 5, 7])
    expect(notes[0]?.message).toContain("`defineAction<Order>()<undefined, Order>({ … })`")
    expect(notes[1]?.message).toContain("`({ row, has, user })`")
    expect(notes[2]?.message).toContain("get the row first")
    expect(notes[3]?.message).toContain("`defineAction<undefined, Blob>({ … })`")
  })

  test("lists defineApp's permissions written as a function of the user, and leaves the names object alone", () => {
    const source = [
      'import { defineApp } from "@eskais/app-sdk"',
      "export const app = defineApp({ actions,",
      "  permissions: (user: Me) => user.permissions })",
      "export const named = defineApp({ permissions: Permission })",
    ].join("\n")
    const { source: migrated, notes } = migrateApp(source)
    expect(migrated).toBe(source)
    expect(notes.map((entry) => entry.line)).toEqual([3])
    expect(notes[0]?.message).toMatch(/`as const` object[\s\S]*`defineApp<Me>\(\{ … \}\)`/u)
  })

  test("lists an AppActor<unknown> given where an AppActor of the app's user is expected", () => {
    const file = resolve("orders.tsx")
    const message =
      "Type 'AppActor<unknown>' is not assignable to type 'AppActor<{ id: number; permissions: string[]; }>'."
    const found = migrateTypes(
      [{ file, line: 2, column: 3, code: 2322, message }],
      new Map([[file, "const a = 1\n<Orders me={app.as(user)} />"]]),
    )
    expect(found.get(file)?.notes).toEqual([{ line: 2, message: expect.stringContaining("`AppActor<Me>`") as unknown }])
  })

  test("lists definePermissions, capabilities and the session payload, once per name", () => {
    const source = [
      'import { defineCapability, definePermissions, sessionPayload } from "@eskais/app-sdk"',
      "export const permissions = definePermissions({ operations: Op, uses: {} })",
      "export const shippable = defineCapability({ check: () => true })",
      "export const refund = defineAction({ id: 'refund', capabilities: [shippable], run })",
      "export const payload = () => sessionPayload(session)",
      "export const again = () => sessionPayload(other)",
    ].join("\n")
    const { source: migrated, notes } = migrateRules(source)
    expect(migrated).toBe(source)
    expect(notes.map((entry) => entry.line)).toEqual([2, 3, 5, 4])
  })
})

describe("app-sdk migrate on copied parts", () => {
  test("a note's line is read on the text it was found in and placed on the file as written", () => {
    const before = ["import a", "x()", "old()", "y()", "z()"].join("\n")
    const after = ["import a", "import b", "", "x()", "new()", "y()", "z()"].join("\n")
    expect([1, 2, 3, 4, 5].map((line) => lineIn(before, after, line))).toEqual([1, 4, 5, 6, 7])
    const runs = ["a", "one()", "two()", "three()", "b"].join("\n")
    const rewritten = ["a", "x", "1()", "2()", "3()", "b"].join("\n")
    expect([2, 3, 4].map((line) => lineIn(runs, rewritten, line))).toEqual([2, 3, 4])
  })
})
