import { readFileSync, writeFileSync } from "node:fs"

import { pinnedShadcnFiles, pinShadcn } from "./shadcn-pin.mjs"

const { devDependencies } = JSON.parse(readFileSync("package.json", "utf8")) as { devDependencies: { shadcn: string } }
for (const file of pinnedShadcnFiles()) {
  const source = readFileSync(file, "utf8")
  const pinned = pinShadcn(source, devDependencies.shadcn)
  if (pinned !== source) writeFileSync(file, pinned)
}
