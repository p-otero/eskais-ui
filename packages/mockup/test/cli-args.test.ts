import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"

const home = resolve(import.meta.dirname, "..")
const repo = resolve(home, "../..")
const cli = join(home, "src", "cli.ts")
const root = mkdtempSync(join(repo, "apps", "showcase", ".mockup-cli-args-"))

function run(args: string[], env: Record<string, string> = {}, cwd = root) {
  const result = spawnSync("bun", [cli, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } })
  return { code: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

beforeAll(() => {
  mkdirSync(join(root, "src", "components", "ui"), { recursive: true })
  mkdirSync(join(root, ".mockups", "hello"), { recursive: true })
  writeFileSync(join(root, "src", "index.css"), '@import "tailwindcss";\n')
  writeFileSync(
    join(root, "components.json"),
    JSON.stringify({
      tailwind: { css: "src/index.css" },
      aliases: { components: "@/components", ui: "@/components/ui" },
    }),
  )
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { jsx: "react-jsx", paths: { "@/*": ["./src/*"] } } }),
  )
  writeFileSync(
    join(root, ".mockups", "hello", "screen.tsx"),
    "export default function Hello() {\n  return <p>Hello</p>\n}\n",
  )
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("flags a command doesn't read", () => {
  test("warn on stderr, name the commands that read the flag, and keep the exit code", () => {
    const result = run(["inspect", "--theme", "dark", "--max=3"])
    expect(result.code).toBe(0)
    expect(result.stderr).toBe(
      [
        "warning: inspect ignores --theme; it works with build and validate",
        "warning: inspect ignores --max; it works with build and validate",
        "",
      ].join("\n"),
    )
    expect(result.stdout).toContain("css src/index.css")
  })

  test("a value given to a switch is a warning, and the switch still applies", () => {
    const result = run(["inspect", "--json=no"])
    expect(result.code).toBe(0)
    expect(result.stderr).toBe('warning: --json takes no value; "--json=no" is read as --json\n')
    expect(() => JSON.parse(result.stdout) as unknown).not.toThrow()
  })

  test("a value flag that takes the next flag as its value warns, and the run goes on as before", () => {
    const result = run(["inspect", "--css", "--json"])
    expect(result.code).toBe(2)
    expect(result.stderr).toContain(
      'warning: --css took "--json" as its value; give --css its value before --json, or write --css=--json',
    )
    expect(result.stderr).toContain("does not exist")
  })

  test("a second mockup name is a warning that names it", { timeout: 120_000 }, () => {
    const result = run(["build", "hello", "other", "--json"])
    expect(result.stderr).toBe(
      [
        "warning: build ignores --json; it works with inspect, validate, gallery and classes",
        'warning: build takes one mockup name; it ignores "other"',
        "",
      ].join("\n"),
    )
    expect(result.code).toBe(0)
  })

  test("an unknown flag is still exit 2, with the closest flag and the ones the command takes", () => {
    const result = run(["validate", "hello", "--no-agents"])
    expect(result.code).toBe(2)
    expect(result.stderr.trim()).toBe(
      'unknown option "--no-agents" (did you mean --no-agent?); validate takes --project, --css, --tsconfig, --tailwind, --debug, --theme, --scheme, --out, --max, --state, --gallery, --no-agent, --strict and --json',
    )
  })

  test("with --strict, a flag build ignores is exit 2 with nothing built", () => {
    const ignored = run(["build", "hello", "--allow", "x", "--strict"])
    expect(ignored.code).toBe(2)
    expect(ignored.stderr.trim()).toBe("build ignores --allow; it works with classes (--strict)")
    expect(ignored.stdout).toBe("")
  })

  test("with --strict, a second name validate ignores is exit 2", () => {
    const named = run(["validate", "hello", "other", "--strict"])
    expect(named.code).toBe(2)
    expect(named.stderr.trim()).toBe('validate takes one mockup name; it ignores "other" (--strict)')
  })

  test("with --strict, a value given to --strict is exit 2", () => {
    const valued = run(["build", "hello", "--strict=yes"])
    expect(valued.code).toBe(2)
    expect(valued.stderr.trim()).toBe('--strict takes no value; "--strict=yes" is read as --strict (--strict)')
  })

  test("--strict is a warning, not a stop, on a command that doesn't read it", () => {
    const result = run(["inspect", "--strict"])
    expect(result.code).toBe(0)
    expect(result.stderr).toBe("warning: inspect ignores --strict; it works with build and validate\n")
  })

  test("a flag that already stopped a command still does, with no warning beside it", () => {
    const result = run(["inspect", "--state", "empty"])
    expect(result.code).toBe(2)
    expect(result.stderr.trim()).toBe("--state works with build and validate")
  })
})

describe("an unexpected error", () => {
  const broken = mkdtempSync(join(repo, "apps", "showcase", ".mockup-cli-broken-"))
  writeFileSync(join(broken, "components.json"), "{ not json")
  afterAll(() => {
    rmSync(broken, { recursive: true, force: true })
  })

  test("is one line and exit 1, without the stack", () => {
    const result = run(["inspect"], {}, broken)
    expect(result.code).toBe(1)
    const lines = result.stderr.trim().split("\n")
    expect(lines[0]).toMatch(/^eskais-mockup: unexpected error: \S/)
    expect(lines.slice(1)).toEqual(["run again with --debug (or DEBUG=eskais-mockup) for the stack"])
  })

  const asked: { given: string; args: string[]; env: Record<string, string> }[] = [
    { given: "--debug", args: ["inspect", "--debug"], env: {} },
    { given: "DEBUG=eskais-mockup", args: ["inspect"], env: { DEBUG: "eskais-mockup" } },
  ]
  test.each(asked)("prints the stack with $given", ({ args, env }) => {
    const result = run(args, env, broken)
    expect(result.code).toBe(1)
    expect(result.stderr).toMatch(/^eskais-mockup: unexpected error: /)
    expect(result.stderr).toMatch(/\n\s+at /)
  })
})
