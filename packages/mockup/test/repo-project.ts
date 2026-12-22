import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"

export const repo = resolve(import.meta.dirname, "../../..")

function json(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

function read(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(repo, path), "utf8")) as Record<string, unknown>
}

/**
 * A temporary project beside the showcase with a copy of the repository's components and its aliases, stylesheet and
 * packages, so a test builds mockups in its own `.mockups` instead of the repository's. The caller removes it.
 */
export function repoProject(prefix: string): string {
  const root = mkdtempSync(join(repo, "apps", "showcase", prefix))
  const up = relative(root, repo).replaceAll("\\", "/")
  const components = read("components.json") as { tailwind: Record<string, unknown> }
  json(join(root, "components.json"), {
    ...components,
    tailwind: { ...components.tailwind, css: `${up}/apps/showcase/src/index.css` },
  })
  const manifest = read("package.json")
  json(join(root, "package.json"), {
    name: "mockup-repo-project",
    private: true,
    type: "module",
    dependencies: manifest["dependencies"],
    devDependencies: manifest["devDependencies"],
  })
  for (const dir of ["ui", "lib", "blocks"])
    cpSync(join(repo, "registry", dir), join(root, "registry", dir), { recursive: true })
  const { compilerOptions } = read("tsconfig.json") as { compilerOptions: { paths: Record<string, string[]> } }
  const paths = Object.fromEntries(
    Object.entries(compilerOptions.paths).map(([alias, targets]) => [
      alias,
      targets.map((target) => (target.startsWith("./registry/") ? target : `${up}/${target.slice(2)}`)),
    ]),
  )
  json(join(root, "tsconfig.json"), {
    extends: `${up}/tsconfig.json`,
    compilerOptions: { paths },
    include: ["registry", ".mockups"],
  })
  return root
}
