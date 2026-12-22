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
const strictPresetPath = "registry/rules/eskais-ui-strict.oxlintrc.json"
const installedDirectory = {
  "registry:ui": "src/components/ui",
  "registry:lib": "src/lib",
  "registry:hook": "src/hooks",
  "registry:component": "src/components",
}

const registry = JSON.parse(readFileSync("registry.json", "utf8"))
const ownFiles = registry.items.flatMap((item) => item.files ?? [])
// Spec: shadcn writes a file's own `target` under `src/` in a project that has one, and `~/` targets at the root.
const installedInSrc = ownFiles
  .filter((file) => file.target !== undefined && !file.target.startsWith("~/"))
  .map((file) => ({ path: file.path, installedAt: `src/${file.target}` }))
const isLinted = (file) => /\.[jt]sx?$/.test(file.path)
const targetedFiles = installedInSrc.filter(isLinted)
const importedData = installedInSrc.filter((file) => !isLinted(file))
const shippedFiles = ownFiles
  .filter((file) => file.type in installedDirectory)
  .map((file) => ({
    path: file.path,
    installedAt: `${installedDirectory[file.type]}/${basename(file.path)}`,
  }))
  .concat(targetedFiles)
const appSdkVersion = JSON.parse(readFileSync("packages/app-sdk/package.json", "utf8")).version

const consumer = mkdtempSync(join(tmpdir(), "eskais-lint-installed-"))

function installLikeShadcn() {
  for (const file of [...shippedFiles, ...importedData]) {
    mkdirSync(dirname(join(consumer, file.installedAt)), { recursive: true })
    copyFileSync(file.path, join(consumer, file.installedAt))
  }
  symlinkSync(resolve("node_modules"), join(consumer, "node_modules"), "junction")
  copyFileSync(presetPath, join(consumer, "eskais-ui.oxlintrc.json"))
  copyFileSync(strictPresetPath, join(consumer, "eskais-ui-strict.oxlintrc.json"))
  for (const file of readdirSync("registry/rules").filter((name) => name.endsWith(".js"))) {
    copyFileSync(`registry/rules/${file}`, join(consumer, file))
  }
  // Spec: a project with App SDK, so the rules that run only there (eskais/data-through-resource) check every file.
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify({
      type: "module",
      dependencies: { "@eskais/app-sdk": appSdkVersion },
    }),
  )
  writeFileSync(
    join(consumer, "components.json"),
    JSON.stringify({
      tailwind: { config: "", css: "src/index.css", cssVariables: true },
      aliases: {
        components: "@/components",
        ui: "@/components/ui",
        utils: "@/lib/utils",
        lib: "@/lib",
      },
    }),
  )
  writeFileSync(
    join(consumer, "src/index.css"),
    `@import "tailwindcss";\n${readFileSync("registry/styles/theme.css", "utf8")}`,
  )
  writeFileSync(
    join(consumer, ".oxlintrc.json"),
    JSON.stringify({
      extends: ["./eskais-ui.oxlintrc.json"],
      options: { reportUnusedDisableDirectives: "error" },
    }),
  )
  writeFileSync(
    join(consumer, "strict.oxlintrc.json"),
    JSON.stringify({
      extends: ["./eskais-ui.oxlintrc.json", "./eskais-ui-strict.oxlintrc.json"],
      options: { reportUnusedDisableDirectives: "error" },
    }),
  )
  writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify(strictTsconfig()))
}

// Spec: the strict preset's checks depend on the compiler options; it expects strict and noUncheckedIndexedAccess.
// App SDK resolves to its source, as its published declarations would.
function strictTsconfig() {
  const sdk = resolve("packages/app-sdk").replaceAll("\\", "/")
  return {
    compilerOptions: {
      target: "ES2024",
      lib: ["ES2024", "DOM", "DOM.Iterable"],
      module: "ESNext",
      moduleResolution: "Bundler",
      jsx: "react-jsx",
      resolveJsonModule: true,
      strict: true,
      noUncheckedIndexedAccess: true,
      skipLibCheck: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      types: [],
      paths: {
        "@/lib/*": ["./src/lib/*"],
        "@/hooks/*": ["./src/hooks/*"],
        "@/components/ui/*": ["./src/components/ui/*"],
        "@/components/*": ["./src/components/*"],
        "@eskais/app-sdk": [`${sdk}/src/index.ts`],
        "@eskais/app-sdk/react": [`${sdk}/src/react/index.ts`],
        "@eskais/app-sdk/appearance": [`${sdk}/src/appearance/light.ts`],
        "@eskais/app-sdk/next": [`${sdk}/src/next/index.ts`],
        "@eskais/app-sdk/next/server": [`${sdk}/src/next/server/index.ts`],
        "@eskais/app-sdk/files": [`${sdk}/src/entry/files.ts`],
        "@eskais/app-sdk/files/react": [`${sdk}/src/react/entry/files.ts`],
        "@eskais/app-sdk/live": [`${sdk}/src/entry/live.ts`],
        "@eskais/app-sdk/live/react": [`${sdk}/src/react/entry/live.ts`],
        "@eskais/app-sdk/history": [`${sdk}/src/entry/history.ts`],
        "@eskais/app-sdk/history/react": [`${sdk}/src/react/entry/history.ts`],
        "@eskais/app-sdk/features": [`${sdk}/src/entry/features.ts`],
        "@eskais/app-sdk/features/react": [`${sdk}/src/react/entry/features.ts`],
        "@eskais/app-sdk/settings": [`${sdk}/src/entry/settings.ts`],
        "@eskais/app-sdk/i18n": [`${sdk}/src/entry/i18n.ts`],
        "@eskais/app-sdk/spring": [`${sdk}/src/entry/spring.ts`],
        "@eskais/app-sdk/settings/react": [`${sdk}/src/react/entry/settings.ts`],
        "@eskais/app-sdk/auth": [`${sdk}/src/entry/auth.ts`],
        "@eskais/app-sdk/auth/react": [`${sdk}/src/react/entry/auth.ts`],
        "@eskais/app-sdk/blocks": [`${sdk}/src/entry/blocks.ts`],
        "@eskais/app-sdk/blocks/react": [`${sdk}/src/react/entry/blocks.ts`],
        "@eskais/app-sdk/locales/*": [`${sdk}/locales/*`],
      },
    },
    include: ["src"],
  }
}

function lintInstalled(args = []) {
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [resolve("node_modules/oxlint/bin/oxlint"), ...args, "--format", "default", "src"],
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
  const runs = [
    { preset: presetPath, args: [] },
    {
      preset: `${presetPath} with ${strictPresetPath}`,
      args: ["--type-aware", "-c", "strict.oxlintrc.json"],
    },
  ]
  for (const { preset, args } of runs) {
    const { output, problems } = lintInstalled(args)
    if (problems.length) {
      console.error(output)
      console.error(`The installed registry files fail the consumer preset (${preset}): ${problems.join(", ")}.`)
      process.exitCode = 1
    } else {
      console.log(`The ${shippedFiles.length} installed registry files pass the consumer preset (${preset}).`)
    }
  }
} finally {
  if (existsSync(join(consumer, "node_modules"))) unlinkSync(join(consumer, "node_modules"))
  rmSync(consumer, { recursive: true, force: true })
}
