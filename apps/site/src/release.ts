import { dependencies, devDependencies, version } from "../../../package.json"

// Spec: raw.githubusercontent.com serves a branch over a tag of the same name, so the site, deployed only from a
// release, pins its version through `refs/tags/`.
const releaseTag = `v${version}`
const registryUrl = `https://raw.githubusercontent.com/p-otero/eskais-ui/refs/tags/${releaseTag}/public/r/{name}.json`

const uiSdkVersion = dependencies["@ui-sdk/react"]
const lucideFloor = dependencies["lucide-react"]

// Spec: every command runs the shadcn release that each Eskais UI release is checked with, the repository's own pin, so
// a newer shadcn can't write files differently under a published version.
const shadcnVersion = devDependencies.shadcn
const shadcn = `shadcn@${shadcnVersion}`

// Spec: Vercel's skills CLI installs the agent skills. Pinned to a release at least 7 days old, so pnpm dlx runs it under
// pnpm's default minimumReleaseAge, like the registry's own pins.
const skillsCliVersion = "1.8.1"

export { lucideFloor, registryUrl, releaseTag, shadcn, shadcnVersion, skillsCliVersion, uiSdkVersion, version }
