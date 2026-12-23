import { describe, expect, it } from "vitest"

import { main } from "../../src/cli/cli.ts"

async function printed(...argv: string[]) {
  const lines: string[] = []
  const code = await main(argv, import.meta.dirname, (line) => lines.push(line))
  return { code, text: lines.join("\n") }
}

describe("app-sdk --help", () => {
  it.each([
    [["check"], "app-sdk check [--app"],
    [["contract"], "app-sdk contract (--url"],
    [["openapi"], "app-sdk openapi [--app"],
    [["routes"], "app-sdk routes --from"],
    [["adopt"], "app-sdk adopt [<path>"],
    [["i18n", "check"], "app-sdk i18n check"],
    [["i18n", "translate"], "app-sdk i18n translate"],
    [["i18n", "audit"], "app-sdk i18n audit"],
  ])("prints the usage of %j alone, with either flag", async (command, start) => {
    for (const { code, text } of await Promise.all(["--help", "-h"].map((flag) => printed(...command, flag)))) {
      expect(code).toBe(0)
      expect(text.startsWith(start)).toBe(true)
      expect(text.match(/^app-sdk /gmu)).toHaveLength(1)
    }
  })

  it("prints every command without one, and answers 2 to a command it doesn't have", async () => {
    const all = await printed()
    expect(all.code).toBe(0)
    expect(all.text.match(/^app-sdk /gmu)).toHaveLength(9)
    expect(await printed("--help")).toEqual(all)
    expect(await printed("publish")).toEqual({ code: 2, text: all.text })
    expect((await printed("i18n", "--help")).text.match(/^app-sdk i18n /gmu)).toHaveLength(3)
  })

  it("answers 2 to contract without exactly one of --url and --handlers", async () => {
    expect((await printed("contract")).code).toBe(2)
    expect((await printed("contract", "--url", "http://x", "--handlers", "x.ts")).code).toBe(2)
    expect(await printed("contract", "--url", "http://x", "--actor", "nobody")).toEqual({
      code: 2,
      text: "--actor nobody: write it as <name>=<header>:<value>",
    })
  })
})
