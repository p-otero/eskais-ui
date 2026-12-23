import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import { expect, test } from "vitest"

const site = join(import.meta.dirname, "..", "apps", "site", "src")

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

test("the site renders no raw <a>, <button>, <input> or <pre>", () => {
  const found = sources(site).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /<(a|button|input|pre)(\s|>|\/|$)/.test(line) && !/^\s*(\/\/|\*|")/.test(line.trim()))
      .map(({ line, index }) => `${relative(site, file)}:${index + 1}: ${line.trim()}`),
  )
  expect(found).toEqual([])
})

// Spec: the build draws the social cards under /og/ after bundling, so they have no source to import.
const absoluteAssetPath =
  /["'`]\/(?!og[/$])[^"'`\s]+\.(?:avif|gif|glb|gltf|hdr|jpe?g|mp3|mp4|png|svg|wav|webm|webp|woff2?)["'`]/

test.each(["site", "showcase"])("the %s imports its assets instead of naming them from the server root", (app) => {
  const folder = join(import.meta.dirname, "..", "apps", app, "src")
  const found = sources(folder).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => absoluteAssetPath.test(line))
      .map(({ line, index }) => `${relative(folder, file)}:${index + 1}: ${line.trim()}`),
  )
  expect(found).toEqual([])
})

test("no snippet on the site sets baseUrl, which TypeScript 7 removed", () => {
  const found = sources(site).filter((file) => /"baseUrl"\s*:/.test(readFileSync(file, "utf8")))
  expect(found.map((file) => relative(site, file))).toEqual([])
})
