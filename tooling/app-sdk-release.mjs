import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { isPublished } from "./mockup-release.mjs"

const packageName = "@eskais/app-sdk"

/**
 * The version a release publishes. App SDK keeps its own version, apart from the library's: a release publishes it
 * only when npm lacks it, and the registry items must pin that version.
 */
export function appSdkVersion({ version, pins }) {
  const others = [...new Set(pins)].filter((pin) => pin !== version)
  if (others.length > 0) throw new Error(`packages/app-sdk is ${version} and registry items pin ${others.join(", ")}`)
  return version
}

export function pinsOf(registry) {
  const prefix = `${packageName}@`
  return registry.items.flatMap((item) =>
    (item.dependencies ?? []).filter((spec) => spec.startsWith(prefix)).map((spec) => spec.slice(prefix.length)),
  )
}

const read = (path) => JSON.parse(readFileSync(join(import.meta.dirname, "..", path), "utf8"))

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = appSdkVersion({
    version: read("packages/app-sdk/package.json").version,
    pins: pinsOf(read("registry.json")),
  })
  const { status } = await fetch(`https://registry.npmjs.org/${encodeURIComponent(packageName)}/${version}`)
  console.log(`version=${version}\npublished=${String(isPublished(status))}`)
}
