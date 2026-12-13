import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, test, vi } from "vitest"

import { bareName, matchPaths, pathSpecifierOf, type MockupProject } from "../src/project"
import { cachedFile } from "../src/registry"
import { itemStylesheet, resolveIcons } from "../src/registry-css"
import { RegistrySources, splitAddress } from "../src/registry-sources"

const root = mkdtempSync(join(tmpdir(), "mockup-sources-"))

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

function writeItem(registry: string, name: string, document: unknown) {
  const path = join(root, registry, `${name}.json`)
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, JSON.stringify(document))
}

const item = (name: string, from: string) => ({ name, files: [{ path: `${name}.tsx`, content: `// ${from}` }] })

function project(registries: MockupProject["registries"], style: string | null = "base-nova") {
  return { root, registries, style } as MockupProject
}

const local = (url: string) => ({ url, params: {}, headers: {} })

writeItem("shadcn/styles/base-nova", "registry", { items: [{ name: "badge" }, { name: "dot" }] })
writeItem("shadcn/styles/base-nova", "badge", item("badge", "shadcn"))
writeItem("shadcn/styles/base-nova", "dot", item("dot", "shadcn"))
writeItem("acme", "registry", { items: [{ name: "badge" }, { name: "pulse" }] })
writeItem("acme", "badge", item("badge", "acme"))
writeItem("acme", "pulse", item("pulse", "acme"))
writeItem("plain", "dot", item("dot", "plain"))
vi.stubEnv("REGISTRY_URL", join(root, "shadcn"))

const acme = { "@acme": local("./acme/{name}.json") }

async function addressOf(sources: RegistrySources, address: string) {
  return (await sources.find(address)).address
}

describe("RegistrySources", () => {
  test("a project without registries reads shadcn/ui's, in its own style", async () => {
    const sources = new RegistrySources(project({}))
    expect(sources.configured).toEqual(["@shadcn"])
    expect(await addressOf(sources, "badge")).toBe("@shadcn/badge")
  })

  test("a bare name comes from the configured registries first, then from shadcn/ui", async () => {
    const sources = new RegistrySources(project(acme))
    expect(await addressOf(sources, "badge")).toBe("@acme/badge")
    expect(await addressOf(sources, "dot")).toBe("@shadcn/dot")
    expect(await addressOf(sources, "@shadcn/badge")).toBe("@shadcn/badge")
  })

  test("a bare registryDependency is shadcn/ui's, as shadcn reads it, and a namespaced one its own", async () => {
    const sources = new RegistrySources(project(acme))
    const { source } = await sources.find("pulse")
    expect((await sources.findDependency("badge", source)).address).toBe("@shadcn/badge")
    expect((await sources.findDependency("@acme/badge", source)).address).toBe("@acme/badge")
    expect((await sources.findDependency("@renamed/pulse", source)).address).toBe("@acme/pulse")
  })

  test("a registry without an index still serves its items by name", async () => {
    const sources = new RegistrySources(project({ "@plain": local("./plain/{name}.json") }))
    expect(await addressOf(sources, "dot")).toBe("@plain/dot")
    expect(await addressOf(sources, "badge")).toBe("@shadcn/badge")
  })

  test("names the registries and what they offer when none has the item", async () => {
    const sources = new RegistrySources(project(acme))
    await expect(sources.find("nothing")).rejects.toThrow(/no configured registry has the item "nothing"; available: /)
    await expect(sources.find("@other/badge")).rejects.toThrow(/components\.json has no @other registry/)
  })

  test("a header's variable that isn't set is named, and never its value", async () => {
    const config = {
      url: "https://example.com/{name}.json",
      params: {},
      headers: { Authorization: "Bearer ${MISSING}" },
    }
    const sources = new RegistrySources(project({ "@private": config }))
    expect((await sources.load("@private")).indexError).toBe(
      "the @private registry needs the environment variable MISSING, which is not set",
    )
  })

  test("splits an address", () => {
    expect(splitAddress("@acme/pulse")).toEqual({ namespace: "@acme", name: "pulse" })
    expect(splitAddress("pulse")).toEqual({ namespace: null, name: "pulse" })
  })
})

describe("what shadcn add would write", () => {
  test("an item's cssVars and css become theme, variable and at-rules under the project's own", () => {
    expect(
      itemStylesheet({
        name: "pulse",
        cssVars: {
          theme: { "animate-ring": "ring 1s" },
          light: { glow: "oklch(0.5 0 0)" },
          dark: { glow: "oklch(1 0 0)" },
        },
        css: { '@import "other"': {}, "@keyframes ring": { to: { opacity: "0" } }, "@utility ring": { color: "red" } },
      }),
    ).toBe(
      "@theme default inline {\n  --color-glow: var(--glow);\n  --animate-ring: ring 1s;\n}\n@layer theme {:root {\n  --glow: oklch(0.5 0 0);\n}}\n@layer theme {.dark {\n  --glow: oklch(1 0 0);\n}}\n@keyframes ring {\nto {\nopacity: 0;\n}\n}\n@utility ring {\ncolor: red;\n}\n",
    )
    expect(itemStylesheet({ name: "plain" })).toBe("")
  })

  const placeholder =
    '"use client"\n\nimport { IconPlaceholder } from "@/app/(create)/components/icon-placeholder"\n\nexport const Close = () => <IconPlaceholder lucide="XIcon" tabler="IconX" hugeicons="Cancel01Icon" className="size-4" />\n'

  test("icons come from the library components.json chose", () => {
    expect(resolveIcons(placeholder, "tabler")).toBe(
      '"use client"\n\nimport { IconX } from "@tabler/icons-react"\n\nexport const Close = () => <IconX className="size-4" />\n',
    )
    expect(resolveIcons(placeholder, null)).toContain('import { XIcon } from "lucide-react"')
    expect(resolveIcons(placeholder, "hugeicons")).toContain(
      '<HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} className="size-4" />',
    )
    expect(resolveIcons(placeholder, "other")).toBe(placeholder)
  })
})

describe("imports", () => {
  test("a namespaced import reads its own registry's files, a bare one any", () => {
    writeFileSync(join(root, "acme", "pulse.tsx"), "")
    const cache = [
      { prefix: "@registry/", dir: join(root, "acme") },
      { prefix: "@registry/@acme/", dir: join(root, "acme") },
    ]
    expect(cachedFile(cache, "@registry/pulse")).toBe(join(root, "acme", "pulse.tsx"))
    expect(cachedFile(cache, "@registry/@acme/pulse")).toBe(join(root, "acme", "pulse.tsx"))
    expect(cachedFile(cache, "@registry/@other/pulse")).toBeUndefined()
  })

  test("an alias is never a package name", () => {
    expect(["@/components/ui/button", "~/lib/utils", "#lib/utils", "./a", "node:fs"].map(bareName)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ])
    expect(["react/jsx-runtime", "@base-ui/react/button"].map(bareName)).toEqual(["react", "@base-ui/react"])
  })

  test("paths match the longest pattern first and read back as imports", () => {
    const paths = {
      base: root,
      entries: [
        { pattern: "@/*", target: "./src/*" },
        { pattern: "@/ui/*", target: "./ui/*" },
        { pattern: "@workspace/ui/*", target: "./packages/ui/src/*" },
      ],
    }
    expect(matchPaths(paths, "@/ui/button")).toEqual([join(root, "ui", "button"), join(root, "src", "ui", "button")])
    expect(matchPaths(paths, "react")).toEqual([])
    expect(pathSpecifierOf(paths, join(root, "packages", "ui", "src", "lib", "utils.ts"))).toBe(
      "@workspace/ui/lib/utils",
    )
    expect(pathSpecifierOf(paths, join(root, "elsewhere", "utils.ts"))).toBeNull()
  })
})
