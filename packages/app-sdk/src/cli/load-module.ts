import { createRequire } from "node:module"
import { join } from "node:path"
import { stripVTControlCharacters } from "node:util"

import { importBundled } from "./bundle-module.ts"
import { importInNode, SourceNotReadable } from "./node-module.ts"
import { installCommand } from "./package-manager.ts"

const readable = (error: unknown) =>
  stripVTControlCharacters(error instanceof Error ? error.message : String(error))
    .replaceAll(/^ +at .*$/gmu, "")
    .trim()

function resolvedFrom(file: string, id: string): string | undefined {
  try {
    return createRequire(file).resolve(id)
  } catch {
    return undefined
  }
}

// Spec: Vite bundles with Rolldown since version 8, and pnpm leaves it beside Vite, out of the project's reach.
function projectBundler(project: string): string | undefined {
  const vite = resolvedFrom(project, "vite/package.json")
  return resolvedFrom(project, "rolldown") ?? (vite === undefined ? undefined : resolvedFrom(vite, "rolldown"))
}

/**
 * Imports a module of the project as its own build would: TypeScript, JSX, the `paths` of its tsconfig, JSON, styles
 * and images. It's bundled with the Rolldown the project has, Vite's included; without one Node loads it, with the
 * compiler of the project's Next.js for the JSX. Rejects with what the bundler, Node or the module says.
 */
export async function loadModule(cwd: string, path: string): Promise<unknown> {
  const project = join(cwd, "package.json")
  const bundler = projectBundler(project)
  try {
    return await (bundler === undefined
      ? importInNode(cwd, path, resolvedFrom(project, "next/dist/build/swc"))
      : importBundled(bundler, cwd, path))
  } catch (error) {
    const said = readable(error)
    throw new Error(
      error instanceof SourceNotReadable
        ? `${said}\nNode reads no JSX or enums on its own. Add a bundler for this command and run it again: ${installCommand(cwd, "rolldown")}`
        : said,
      { cause: error },
    )
  }
}
