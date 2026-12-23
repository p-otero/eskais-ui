import { readFileSync, writeFileSync } from "node:fs"

const versionModule = "packages/mockup/src/version.ts"
const { version, devDependencies } = JSON.parse(readFileSync("package.json", "utf8")) as {
  version: string
  devDependencies: { shadcn: string }
}
const source = `export const version = ${JSON.stringify(version)}
export const shadcnVersion = ${JSON.stringify(devDependencies.shadcn)}
`
const manifest = "packages/mockup/package.json"
const document = JSON.parse(readFileSync(manifest, "utf8")) as { version: string }
if (document.version !== version) {
  document.version = version
  writeFileSync(
    manifest,
    `${JSON.stringify(document, null, 2)}
`,
  )
}
if (readFileSync(versionModule, "utf8") !== source) writeFileSync(versionModule, source)
