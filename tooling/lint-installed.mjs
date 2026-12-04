import { spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"

const presetPath = "registry/rules/eskais-ui.oxlintrc.json"
const installedDirectory = {
  "registry:ui": "src/components/ui",
  "registry:lib": "src/lib",
  "registry:hook": "src/hooks",
  "registry:component": "src/components",
}

const registry = JSON.parse(readFileSync("registry.json", "utf8"))
const shippedFiles = registry.items
  .flatMap((item) => item.files ?? [])
  .filter((file) => file.type in installedDirectory)
  .map((file) => ({ path: file.path, installedAt: `${installedDirectory[file.type]}/${basename(file.path)}` }))

const consumer = mkdtempSync(join(tmpdir(), "eskais-lint-installed-"))

function installLikeShadcn() {
  for (const file of shippedFiles) {
    mkdirSync(dirname(join(consumer, file.installedAt)), { recursive: true })
    copyFileSync(file.path, join(consumer, file.installedAt))
  }
  symlinkSync(resolve("node_modules"), join(consumer, "node_modules"), "junction")
  copyFileSync(presetPath, join(consumer, "eskais-ui.oxlintrc.json"))
  for (const file of readdirSync("registry/rules").filter((name) => name.endsWith(".js"))) {
    copyFileSync(`registry/rules/${file}`, join(consumer, file))
  }
  writeFileSync(join(consumer, "package.json"), JSON.stringify({ type: "module" }))
  writeFileSync(
    join(consumer, "components.json"),
    JSON.stringify({
      tailwind: { config: "", css: "src/index.css", cssVariables: true },
      aliases: { components: "@/components", ui: "@/components/ui", utils: "@/lib/utils", lib: "@/lib" },
    }),
  )
  writeFileSync(
    join(consumer, "src/index.css"),
    `@import "tailwindcss";\n${readFileSync("registry/styles/theme.css", "utf8")}`,
  )
  writeFileSync(
    join(consumer, ".oxlintrc.json"),
    JSON.stringify({ extends: ["./eskais-ui.oxlintrc.json"], options: { reportUnusedDisableDirectives: "error" } }),
  )
}

function lintInstalled() {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [resolve("node_modules/oxlint/bin/oxlint"), "--format", "default", "src"],
    { cwd: consumer, encoding: "utf8" },
  )
  const output = stdout + stderr
  const lintedFiles = Number(/Finished in .* on (\d+) files/.exec(output)?.[1] ?? 0)
  const unused = output.split("Unused oxlint-disable directive").length - 1
  const errors = /Found \d+ warnings? and (\d+) errors?/.exec(output)?.[1]
  const problems = [
    lintedFiles < shippedFiles.length &&
      `linted ${lintedFiles} files of the ${shippedFiles.length} the registry installs`,
    unused > 0 && `${unused} unused disable directive${unused === 1 ? "" : "s"}`,
    errors !== "0" && `${errors ?? "an unknown number of"} errors`,
  ].filter(Boolean)
  return { output, problems }
}

try {
  installLikeShadcn()
  const { output, problems } = lintInstalled()
  if (problems.length) {
    console.error(output)
    console.error(`The installed registry files fail the consumer preset (${presetPath}): ${problems.join(", ")}.`)
    process.exitCode = 1
  } else {
    console.log(`The ${shippedFiles.length} installed registry files pass the consumer preset.`)
  }
} finally {
  if (existsSync(join(consumer, "node_modules"))) unlinkSync(join(consumer, "node_modules"))
  rmSync(consumer, { recursive: true, force: true })
}
