#!/usr/bin/env bun
import { bunEngine } from "./bun-engine"
import { main } from "./main"

await main(bunEngine, process.argv.slice(2))
