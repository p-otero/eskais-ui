import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"

import { appSdkLines, appSdkState, appSdkWarnings } from "../src/app-sdk-state"
import { componentDetail, detailText, extractCva, extractType, indexJson, indexText, readExports } from "../src/inspect"
import type { MockupProject } from "../src/project"

const source = `import { cva } from "class-variance-authority"

export const buttonVariants = cva("base", {
  variants: { size: { sm: "h-8", lg: "h-10" } },
  defaultVariants: { size: "sm" },
})

type ButtonProps = {
  size?: "sm" | "lg"
  icon?: ReactNode
}

type Alias = Omit<ButtonProps, "size"> & { extra: boolean }

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  surface?: "elevated" | "flat"
}

export function Button({ size }: ButtonProps) {
  return <button data-size={size} />
}

export const BUTTON_SIZES = ["sm", "lg"] as const
export type { ButtonProps }
`

describe("readExports", () => {
  test("lists declarations and re-exports in source order", () => {
    expect(readExports(source)).toEqual([
      { name: "buttonVariants", kind: "value" },
      { name: "CardProps", kind: "type" },
      { name: "Button", kind: "value" },
      { name: "BUTTON_SIZES", kind: "value" },
      { name: "ButtonProps", kind: "type" },
    ])
  })

  test("keeps a name once when it is declared and re-exported", () => {
    const names = readExports("export function Badge() {}\nexport { Badge }\n").map((entry) => entry.name)
    expect(names).toEqual(["Badge"])
  })

  test("reads a curly list of re-exports, with aliases and types", () => {
    expect(readExports('export { Button, buttonVariants as variants, type ButtonProps } from "./button"\n')).toEqual([
      { name: "Button", kind: "value" },
      { name: "variants", kind: "value" },
      { name: "ButtonProps", kind: "type" },
    ])
  })
})

describe("extractType", () => {
  test("reads a type literal through its closing brace", () => {
    expect(extractType(source, "ButtonProps")).toBe(
      ["type ButtonProps = {", '  size?: "sm" | "lg"', "  icon?: ReactNode", "}"].join("\n"),
    )
  })

  test("reads a one-line type alias up to the newline", () => {
    expect(extractType(source, "Alias")).toBe('type Alias = Omit<ButtonProps, "size"> & { extra: boolean }')
  })

  test("reads an interface through its closing brace", () => {
    expect(extractType(source, "CardProps")).toBe(
      ["interface CardProps extends HTMLAttributes<HTMLDivElement> {", '  surface?: "elevated" | "flat"', "}"].join(
        "\n",
      ),
    )
  })

  test("returns null for a type the file does not declare", () => {
    expect(extractType(source, "MissingProps")).toBeNull()
  })
})

describe("extractCva", () => {
  test("reads the whole call, nested objects included", () => {
    const variants = extractCva(source)
    expect(variants.map((variant) => variant.name)).toEqual(["buttonVariants"])
    expect(variants[0]?.text).toContain('defaultVariants: { size: "sm" }')
    expect(variants[0]?.text.endsWith(")")).toBe(true)
  })

  test("reads every call in the file", () => {
    expect(
      extractCva('const a = cva("a")\nconst b = cva("b", { variants: {} })\n').map((variant) => variant.name),
    ).toEqual(["a", "b"])
  })
})

describe("a project's aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "mockup-inspect-"))
  const ui = join(root, "registry", "ui")
  mkdirSync(ui, { recursive: true })
  writeFileSync(
    join(ui, "button.tsx"),
    'import { cva } from "class-variance-authority"\n\nconst buttonVariants = cva("base", { variants: { size: { sm: "h-8" } } })\n\ntype ButtonProps = {\n  size?: "sm"\n}\n\nfunction Button({ size }: ButtonProps) {\n  return null\n}\n\nexport { Button, buttonVariants }\nexport type { ButtonProps }\n',
  )
  writeFileSync(join(ui, "card.tsx"), "function Card() {\n  return null\n}\n\nexport { Card }\n")
  writeFileSync(join(root, "theme.css"), '@import "./palette.css";\n[data-theme="compact"] { --radius: 4px; }\n')
  writeFileSync(join(root, "palette.css"), '[data-theme="glass"] { --glass-blur: 1rem; }\n')
  writeFileSync(join(root, "tsconfig.json"), "{}\n")
  const project: MockupProject = {
    root,
    css: join(root, "theme.css"),
    tsconfig: join(root, "tsconfig.json"),
    entry: null,
    aliases: [{ name: "ui", specifier: "@/components/ui", dir: ui }],
    pathPrefixes: ["@/"],
    imports: null,
    registries: {},
    style: null,
    iconLibrary: null,
    dependencies: new Set(["react"]),
    resolution: { bases: [root], stores: [] },
    runtime: {
      tailwindNode: "",
      tailwindOxide: "",
      react: "",
      reactServer: "",
      tailwindPackage: null,
      tailwindVersion: "4.3.5",
      reactVersion: "19.3.1",
    },
  }

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test("the compact index lists the files, their exports and the themes the css imports", () => {
    const index = indexText(project, root).split("\n")
    expect(index.slice(0, 8)).toEqual([
      "project .",
      "css theme.css",
      "tailwind 4.3.5  react 19.3.1",
      "entry none",
      "providers none",
      "themes compact, default, glass",
      "wrapper none",
      "app-sdk none",
    ])
    expect(index).toContain("  button Button, buttonVariants")
    expect(index).toContain("  card Card")
  })

  test("a name prints its import line, props type and variants", () => {
    const detail = componentDetail(project, "Button")
    expect(detail.specifier).toBe("@/components/ui/button")
    expect(detail.props).toBe('type ButtonProps = {\n  size?: "sm"\n}')
    const text = detailText(detail, root)
    expect(text).toContain('import { Button, buttonVariants } from "@/components/ui/button"')
    expect(text).toContain('import type { ButtonProps } from "@/components/ui/button"')
    expect(text).toContain("const buttonVariants = cva(")
  })

  test("a component without props still prints its import line", () => {
    const detail = componentDetail(project, "Card")
    expect(detail.props).toBeNull()
    expect(detail.importLine).toBe('import { Card } from "@/components/ui/card"')
  })

  test("an unknown name is an environment error", () => {
    expect(() => componentDetail(project, "Nope")).toThrowError(/exports Nope/)
  })
})

describe("App SDK state", () => {
  const root = mkdtempSync(join(tmpdir(), "mockup-app-sdk-"))
  const write = (path: string, text: string) => {
    const file = join(root, ...path.split("/"))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  write("tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }))
  write("node_modules/@eskais/app-sdk/package.json", JSON.stringify({ name: "@eskais/app-sdk", version: "0.8.0" }))
  write("src/app/globals.css", "")
  write(
    "src/app/layout.tsx",
    'import { Providers } from "@/components/providers"\n\nexport default function Layout({ children }) {\n  return <Providers>{children}</Providers>\n}\n',
  )
  write(
    "src/components/providers.tsx",
    'import { DataLayer } from "@eskais/app-sdk/react"\n\nexport function Providers({ children }) {\n  return (\n    <QueryClientProvider>\n      <DataLayer>{children}</DataLayer>\n    </QueryClientProvider>\n  )\n}\n',
  )
  write("src/components/tasks.tsx", 'export function Tasks() {\n  void fetch("/api/tasks")\n  return null\n}\n')
  write(
    "src/app/(signed-in)/[[...path]]/page.tsx",
    'const backend = process.env.BACKEND_URL\n\nexport default async function Page() {\n  const projects = await fetch(`${backend}/api/projects`, { cache: "no-store" })\n  return projects.status\n}\n',
  )
  write(
    "src/lib/members.ts",
    'const membersUrl = "/api/members"\n\nexport const loadMembers = () => fetch(membersUrl).then((response) => response.json())\n',
  )
  write(
    "src/app/products/product-list.tsx",
    'import { QueryClient } from "@tanstack/react-query"\n\nconst client = new QueryClient()\nexport const Products = () => client\n',
  )
  write(
    "src/components/ui/server-data.tsx",
    'import { QueryClient } from "@tanstack/react-query"\n\nexport function createDataClient() {\n  return new QueryClient()\n}\n',
  )
  write("src/app/api/tasks/route.ts", 'export async function GET() {\n  return fetch("/api/upstream")\n}\n')
  const project: MockupProject = {
    root,
    css: join(root, "src", "app", "globals.css"),
    tsconfig: join(root, "tsconfig.json"),
    entry: join(root, "src", "app", "layout.tsx"),
    aliases: [
      {
        name: "components",
        specifier: "@/components",
        dir: join(root, "src", "components"),
      },
    ],
    pathPrefixes: ["@/"],
    imports: null,
    registries: {},
    style: null,
    iconLibrary: null,
    dependencies: new Set(["react", "@eskais/app-sdk"]),
    resolution: { bases: [root], stores: [] },
    runtime: {
      tailwindNode: "",
      tailwindOxide: "",
      react: "",
      reactServer: "",
      tailwindPackage: null,
      tailwindVersion: "4.3.5",
      reactVersion: "19.3.1",
    },
  }

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  test("providers come from the provider modules the entry imports, DataLayer included", () => {
    expect(indexText(project, root).split("\n")).toContain("providers DataLayer, QueryClientProvider")
  })

  test("App SDK without a resource and a raw fetch to the API are warnings", () => {
    const index = indexText(project, root).split("\n")
    expect(index).toContain("app-sdk 0.8.0  resources 0  data-layer src/components/providers.tsx")
    expect(index.some((line) => line.startsWith("warning App SDK is installed but no resource is defined"))).toBe(true)
    expect(
      index.some(
        (line) =>
          line.startsWith('warning raw fetch("/api…") outside a resource in ') &&
          line.includes("src/components/tasks.tsx"),
      ),
    ).toBe(true)
    expect(index.join("\n")).not.toContain("route.ts")
  })

  test("without App SDK installed, nothing about it is a warning", () => {
    const without = { ...appSdkState(project, root), version: null }
    expect(without.rawFetches.length).toBeGreaterThan(0)
    expect(without.queryClients.length).toBeGreaterThan(0)
    expect(appSdkWarnings(without)).toEqual([])
    expect(appSdkLines(without)).toEqual(["app-sdk none"])
  })

  test("a server component's fetch of the backend and a fetch through a URL constant are raw fetches too", () => {
    const json = indexJson(project, root)
    expect(json.appSdk.rawFetches).toEqual(
      expect.arrayContaining(["src/app/(signed-in)/[[...path]]/page.tsx", "src/lib/members.ts"]),
    )
  })

  test("a QueryClient of the app's own is a warning, createDataClient's isn't", () => {
    const json = indexJson(project, root)
    expect(json.appSdk.queryClients).toEqual(["src/app/products/product-list.tsx"])
    expect(json.warnings.some((warning) => warning.startsWith("a QueryClient of its own in src/app/products"))).toBe(
      true,
    )
  })

  test("a resource clears the warning and is listed by name", () => {
    write(
      "src/lib/resources.ts",
      'import { defineResource } from "@eskais/app-sdk"\n\nexport const tasks = defineResource("tasks", { fields: {} })\n',
    )
    const json = indexJson(project, root)
    expect(json.appSdk.resources).toEqual(["tasks"])
    expect(json.appSdk.resourceCount).toBe(1)
    expect(json.warnings.some((warning) => warning.includes("no resource"))).toBe(false)
  })
})
