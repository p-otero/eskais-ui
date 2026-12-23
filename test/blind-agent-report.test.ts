import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterAll, describe, expect, it } from "vitest"

import { report } from "../tooling/blind-agent/report.mjs"

const project = mkdtempSync(join(tmpdir(), "blind-agent-"))
const registry = JSON.parse(readFileSync(join(import.meta.dirname, "..", "registry.json"), "utf8")) as {
  items: { name: string; files?: { path: string; type: string; target?: string }[] }[]
}

function write(path: string, content: string) {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), content)
}

write("package.json", JSON.stringify({ dependencies: { "@eskais/app-sdk": "0.2.0" } }))
write(
  "src/admin/resources.ts",
  `import { defineResource, restService, type Resource } from "@eskais/app-sdk"\nimport { useResourceList } from "@eskais/app-sdk/react"\n`,
)
write(
  "src/hand/customers.tsx",
  [
    `import { useEffect, useState } from "react"`,
    `import { toast } from "sonner"`,
    `export function Customers({ user }: { user: { role: string } }) {`,
    `  const [isLoading, setIsLoading] = useState(false)`,
    `  useEffect(() => { fetch("/api/customers").then(() => setIsLoading(false)) }, [])`,
    `  if (user.role === "admin") toast.success("Loaded")`,
    `  return null`,
    `}`,
  ].join("\n"),
)
write("src/components/ui/button.tsx", `useEffect(() => { fetch("/x") })\n`)
write("src/components/ui/button-link.tsx", `export {}\n`)
write("src/components/ui/button-variants.ts", `export {}\n`)
write("src/components/ui/button-reason-primitive.ts", `export {}\n`)
const skill = registry.items.find((item) => item.name === "eskais-app-sdk-skill")!
for (const file of skill.files ?? []) write(file.target!.slice(2), "# skill\n")
write("transcript.jsonl", `{"tool":"Read","path":"C:\\\\app\\\\.claude\\\\skills\\\\eskais-app-sdk\\\\SKILL.md"}\n`)

afterAll(() => rmSync(project, { recursive: true, force: true }))

describe("the blind-agent report", () => {
  const result = report(project, registry, [join(project, "transcript.jsonl")])

  it("lists the @eskais/app-sdk imports with their entries and names", () => {
    expect(result.dependsOnAppSdk).toBe(true)
    expect(result.appSdkImports).toEqual([
      {
        file: "src/admin/resources.ts",
        entry: "@eskais/app-sdk",
        names: ["defineResource", "restService", "Resource"],
      },
      { file: "src/admin/resources.ts", entry: "@eskais/app-sdk/react", names: ["useResourceList"] },
    ])
  })

  it("finds the installed registry items and leaves their files out of the scan", () => {
    expect(result.installedItems).toEqual(expect.arrayContaining(["button", "eskais-app-sdk-skill"]))
    expect(result.handRolled.every((finding) => finding.file === "src/hand/customers.tsx")).toBe(true)
  })

  it("flags fetching in an effect, a loading flag, a direct toast and a role check", () => {
    expect(result.handRolled.map(({ kind, line }) => [kind, line])).toEqual([
      ["effectFetch", 5],
      ["loadingState", 4],
      ["directToast", 6],
      ["roleCheck", 6],
    ])
  })

  it("reads which skill files the transcript opened", () => {
    expect(result.skillReads).toEqual([{ path: ".agents/skills/eskais-app-sdk/SKILL.md", mentions: 1 }])
  })
})
