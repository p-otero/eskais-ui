import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, test } from "vitest"

import { main } from "../../src/cli/cli.ts"
import { parseResource, routeFiles } from "../../src/cli/routes.ts"

describe("app-sdk routes", () => {
  test("writes one line per screen at real paths", () => {
    const files = routeFiles({ from: "@/resources", resources: [parseResource("customers")] })
    expect(files.map((file) => file.path)).toEqual([
      "customers/index.tsx",
      "customers/new.tsx",
      "customers/$id/index.tsx",
      "customers/$id/edit.tsx",
    ])
    expect(files[3]?.content).toContain('createFileRoute("/customers/$id/edit")(resourceRoute.edit(customers))')
    expect(files[0]?.content).toContain('import { customers } from "@/resources"')
  })

  test("takes the resource's own segments, and refuses what isn't a name or a segment", () => {
    expect(parseResource("customers:clientes:nuevo:editar")).toEqual({
      name: "customers",
      base: "clientes",
      create: "nuevo",
      edit: "editar",
    })
    expect(() => parseResource("bad name")).toThrow(RangeError)
    expect(() => parseResource("customers:../x")).toThrow(/route segment/u)
  })

  test("keeps existing files unless --force", async () => {
    const dir = mkdtempSync(join(tmpdir(), "app-sdk-routes-"))
    const lines: string[] = []
    const args = ["routes", "--from", "@/resources", "--resource", "orders", "--dir", "routes"]
    expect(main(args, dir, (line) => lines.push(line))).toBe(0)
    const edit = join(dir, "routes", "orders", "$id", "edit.tsx")
    writeFileSync(edit, "mine")
    await main(args, dir, (line) => lines.push(line))
    expect(readFileSync(edit, "utf8")).toBe("mine")
    await main([...args, "--force"], dir, (line) => lines.push(line))
    expect(readFileSync(edit, "utf8")).toContain("resourceRoute.edit(orders)")
    expect(main(["routes"], dir, (line) => lines.push(line))).toBe(2)
  })
})
