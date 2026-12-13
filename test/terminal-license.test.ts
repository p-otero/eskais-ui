import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

const licence = readFileSync("node_modules/@xterm/xterm/LICENSE", "utf8")
const copyright = licence.split("\n").find((line) => line.startsWith("Copyright (c) 2017-2019, The xterm.js authors"))
const notice = "The above copyright notice and this permission notice shall be included in"

test("the terminal item ships xterm.js's copyright and permission notice, for the CSS derived from xterm.css", () => {
  expect(copyright, "xterm.js's LICENSE starts with its authors' copyright").toBeTruthy()
  const item = JSON.parse(readFileSync("public/r/terminal.json", "utf8")) as {
    files: { path: string; content: string }[]
  }
  const shipped = item.files.find((file) => file.path === "registry/ui/terminal.tsx")?.content ?? ""
  expect(shipped).toContain(` * ${copyright ?? ""}`)
  expect(shipped).toContain(notice)
  expect(item.files.some((file) => file.content.startsWith("/*\n * License:"))).toBe(false)
})
