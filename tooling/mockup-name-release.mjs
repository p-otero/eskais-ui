import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { isPublished } from "./mockup-release.mjs"

/**
 * The unscoped `eskais-mockup`, a placeholder that keeps the name `npx eskais-mockup` fetches before `@eskais/mockup` is
 * installed. It has its own version, apart from the release's: a release publishes it only when npm lacks that version.
 */
export const mockupNamePackage = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "packages", "mockup-name", "package.json"), "utf8"),
)

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { name, version } = mockupNamePackage
  const { status } = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`)
  console.log(`version=${version}\npublished=${String(isPublished(status))}`)
}
