import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

const installs: readonly (readonly [lockfile: string, command: string])[] = [
  ["pnpm-lock.yaml", "pnpm add -D"],
  ["bun.lock", "bun add -d"],
  ["bun.lockb", "bun add -d"],
  ["yarn.lock", "yarn add -D"],
  ["package-lock.json", "npm install -D"],
]

/** The command that adds a development dependency with the package manager whose lockfile is nearest to `cwd`. */
export function installCommand(cwd: string, name: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const found = installs.find(([lockfile]) => existsSync(join(folder, lockfile)))
    if (found !== undefined) return `${found[1]} ${name}`
    if (dirname(folder) === folder) return `npm install -D ${name}`
  }
}
