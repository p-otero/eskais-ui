import { readdirSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, test } from "vitest"

import { exampleSourceFiles } from "../apps/site/src/docs/example-sources"

const examples = readdirSync(join(import.meta.dirname, "..", "apps", "site", "src", "examples"))
  .filter((name) => name.endsWith(".tsx"))
  .map((name) => name.slice(0, -".tsx".length))

const relativeImports = (code: string) =>
  [...code.matchAll(/^(?:import|export|\})[^\n]*from "\.\/([^"?]+)"/gm)]
    .map((match) => match[1]!)
    .filter((path) => !path.includes("/"))

describe("an example's Code tab", () => {
  test.each(examples)("%s shows every module it imports beside it", async (name) => {
    const files = await exampleSourceFiles(name)
    if (!files) return
    const shown = new Set(files.map((file) => file.title.replace(/\.tsx?$/, "")))
    const missing = files.flatMap((file) =>
      relativeImports(file.code)
        .filter((module) => !shown.has(module))
        .map((module) => `${file.title} imports ./${module}`),
    )
    expect(missing).toEqual([])
  })

  test("re-exports the fixtures it uses from the files that hold them", async () => {
    const files = (await exampleSourceFiles("agent-task-board")) ?? []
    expect(files.map((file) => file.title)).toEqual(["agent-tasks.ts", "fixtures.ts", "agent-task-board-demo.tsx"])
    expect(files[1]!.code).toBe('export { GENERATED_AT, sampleStages, sampleTasks } from "./agent-tasks"\n')
  })
})
