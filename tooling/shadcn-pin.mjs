import { execFileSync } from "node:child_process"

/** Every runnable `shadcn@<version>` in the docs, in a form a sync can rewrite and a test can read. */
export const SHADCN_COMMAND = /\bshadcn@(?:latest|\d+\.\d+\.\d+(?:-[\w.]+)?)(?![\w-])/g

const PINNED = [
  /^README\.md$/,
  /^packages\/[^/]+\/README\.md$/,
  /^(?:packages\/[^/]+\/)?skills\/.+\.md$/,
  /^apps\/next-example\/AGENTS\.md$/,
  /^tooling\/blind-agent\/README\.md$/,
  /^registry\.json$/,
]

/** The committed files whose shadcn commands follow the repository's pin: READMEs, skills and item docs. */
export function pinnedShadcnFiles() {
  return execFileSync("git", ["ls-files"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => PINNED.some((pattern) => pattern.test(file)))
}

/** The source with every `shadcn@latest` or `shadcn@<version>` set to `version`. */
export function pinShadcn(source, version) {
  return source.replaceAll(SHADCN_COMMAND, `shadcn@${version}`)
}
