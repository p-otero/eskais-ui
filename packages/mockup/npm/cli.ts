#!/usr/bin/env node
import { Module } from "node:module"
import process from "node:process"

const [major = 0, minor = 0] = process.versions.node.split(".").map(Number)

// Workaround: pnpm's bin shim puts its whole store on NODE_PATH, so require would find packages the project can't import.
function forgetNodePath() {
  if (process.env["NODE_PATH"] === undefined) return
  delete process.env["NODE_PATH"]
  // oxlint-disable-next-line no-underscore-dangle -- Node's own name for reading NODE_PATH again
  ;(Module as unknown as { _initPaths(): void })._initPaths()
}

if (major > 22 || (major === 22 && minor >= 12)) {
  forgetNodePath()
  await import("./main")
} else {
  console.error(`eskais-mockup needs Node 22.12 or newer; this is ${process.versions.node}`)
  process.exitCode = 2
}
