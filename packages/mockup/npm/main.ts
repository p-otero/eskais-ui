import { main } from "../src/main"
import { nodeEngine } from "./node-engine"

await main(nodeEngine, process.argv.slice(2))
