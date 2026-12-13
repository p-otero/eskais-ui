import { readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

/** The version a release of `ref` publishes, or an error when the tag and the package disagree. */
export function releaseVersion(ref, { root, mockup }) {
  if (root !== mockup) throw new Error(`package.json is ${root} and packages/mockup/package.json is ${mockup}`)
  if (ref !== `refs/tags/v${root}`) throw new Error(`${ref} isn't the tag of package.json's version, v${root}`)
  return root
}

/** Only a 404 means npm lacks the version: an outage must not be read as "not published". */
export function isPublished(status) {
  if (status === 200) return true
  if (status === 404) return false
  throw new Error(`registry.npmjs.org answered ${status}`)
}

const versionOf = (path) => JSON.parse(readFileSync(join(import.meta.dirname, "..", path), "utf8")).version

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const version = releaseVersion(process.env.GITHUB_REF ?? "", {
    root: versionOf("package.json"),
    mockup: versionOf("packages/mockup/package.json"),
  })
  const { status } = await fetch(`https://registry.npmjs.org/${encodeURIComponent("@eskais/mockup")}/${version}`)
  console.log(`version=${version}\npublished=${isPublished(status)}`)
}
