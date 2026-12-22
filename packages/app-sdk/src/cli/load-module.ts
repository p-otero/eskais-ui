import { createRequire } from "node:module"
import { join } from "node:path"
import { stripVTControlCharacters } from "node:util"

import { importBundled } from "./bundle-module.ts"
import { importInNode, SourceNotReadable } from "./node-module.ts"
import type { Beside, ModuleGroup, Settle } from "./module-group.ts"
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
 * and images, and the modules `beside` it. They're bundled with the Rolldown the project has, Vite's included; without
 * one Node loads them, with the compiler of the project's Next.js for the JSX. Rejects with what the bundler, Node or
 * the module says; one beside it that can't be imported is in `unread`.
 */
export async function loadModules(cwd: string, path: string, beside: Beside, settle: Settle): Promise<ModuleGroup> {
  const project = join(cwd, "package.json")
  const bundler = projectBundler(project)
  try {
    if (bundler === undefined)
      return await importInNode({ cwd, path, beside }, resolvedFrom(project, "next/dist/build/swc"), settle)
    const group = await bundled(bundler, cwd, path, beside)
    await settle(group)
    return group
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

/** `loadModules` for one alone. */
export const loadModule = async (cwd: string, path: string): Promise<unknown> =>
  (await loadModules(cwd, path, {}, () => Promise.resolve())).module

// Spec: a source the bundler refuses stops the whole bundle, so the app is read again without the ones beside it.
async function bundled(bundler: string, cwd: string, path: string, beside: Beside): Promise<ModuleGroup> {
  try {
    return await importBundled(bundler, cwd, path, beside)
  } catch (error) {
    if (Object.keys(beside).length === 0) throw error
    const { module } = await importBundled(bundler, cwd, path, {})
    return {
      module,
      beside: {},
      unread: Object.fromEntries(Object.keys(beside).map((name) => [name, readable(error)])),
    }
  }
}
