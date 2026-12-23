import { basename } from "node:path"

import { blockFiles } from "./block-files.ts"
import { lineHash } from "./block-text.ts"
import { versions012 } from "./blocks-012.ts"
import { migrated012 } from "./blocks-012-migrated.ts"
import { blocksShipped } from "./blocks-shipped.ts"
import { type MigrationNote } from "./migrate-source.ts"

export type FoundNote = MigrationNote & { text: string }

type Edits = {
  yours: number[]
  deleted: { after: number; before: number | undefined; count: number }[]
  /** The part of the shorter of the two, the copy or the version, that both have. */
  shared: number
}

// Spec: the copy against each 0.12 version of its file, by the longest common run of non-empty lines: what the copy
// has that the version hasn't is the person's (added or changed), what the version has that the copy hasn't they
// deleted, unless the person's lines stand in their place. The version with the fewest differences is the one they
// started from.
function editsAgainst(copy: readonly { line: number; hash: string }[], version: readonly string[]): Edits {
  const width = version.length + 1
  const common = new Uint16Array((copy.length + 1) * width)
  for (let a = copy.length - 1; a >= 0; a -= 1) {
    for (let b = version.length - 1; b >= 0; b -= 1) {
      common[a * width + b] =
        copy[a]!.hash === version[b]
          ? common[(a + 1) * width + b + 1]! + 1
          : Math.max(common[(a + 1) * width + b]!, common[a * width + b + 1]!)
    }
  }
  const shared = common[0]! / Math.max(1, Math.min(copy.length, version.length))
  const edits: Edits = { yours: [], deleted: [], shared }
  let a = 0
  let b = 0
  const drop = () => {
    const after = a === 0 ? 0 : copy[a - 1]!.line
    const last = edits.deleted.at(-1)
    if (last?.after === after) last.count += 1
    else edits.deleted.push({ after, before: copy[a]?.line, count: 1 })
    b += 1
  }
  while (a < copy.length || b < version.length) {
    if (a < copy.length && b < version.length && copy[a]!.hash === version[b]) {
      a += 1
      b += 1
    } else if (
      b < version.length &&
      (a === copy.length || common[a * width + b + 1]! >= common[(a + 1) * width + b]!)
    ) {
      drop()
    } else {
      edits.yours.push(copy[a]!.line)
      a += 1
    }
  }
  const yours = new Set(edits.yours)
  const changed = ({ after, before }: Edits["deleted"][number]) =>
    yours.has(after) || (before !== undefined && yours.has(before))
  return { ...edits, deleted: edits.deleted.filter((each) => !changed(each)) }
}

const size = (edits: Edits) => edits.yours.length + edits.deleted.reduce((sum, each) => sum + each.count, 0)

const linesOf = (source: string) =>
  source.split(/\r?\n/u).flatMap((text, index) => {
    const hash = lineHash(text)
    return hash === undefined ? [] : [{ line: index + 1, hash }]
  })
const hashesOf = (chunks: readonly string[]) => chunks.join("").match(/.{5}/gu) ?? []

// Spec: each 0.12 version as it shipped, as migrate's passes leave it and as a whole migrate leaves it, so a copy reads
// the same before and after any number of runs.
const versionsOf = (name: string) => [...(versions012[name] ?? []), ...(migrated012[name] ?? [])]

function editsOf(name: string, source: string): Edits | undefined {
  const copy = linesOf(source)
  const found = versionsOf(name).map((chunks) => editsAgainst(copy, hashesOf(chunks)))
  return found.toSorted((x, y) => size(x) - size(y))[0]
}

// Spec: how a block file stands against 0.12: a copy of a file 0.13 changed, of one 0.13 kept, or not a 0.12 copy.
export const CopyKind = { changed: "changed", kept: "kept" } as const
export type CopyKind = (typeof CopyKind)[keyof typeof CopyKind]

// Spec: a file that shares less than half of its lines with the block only has its name.
const leastShared = 0.5

// Spec: a copy with the person's edits matches no 0.12 text, so it's told apart by its lines. For a file 0.13 changed,
// it's a 0.12 copy when it holds more of the lines only 0.12 had than of the lines only 0.13 has, or as many and fewer
// differences from 0.12 than from 0.13; otherwise it was added again. A file 0.13 kept is the same in both, so any
// difference is an edit, which adding its item again overwrites.
export function copyKindOf(name: string, source: string): CopyKind | undefined {
  const edits = editsOf(name, source)
  if (edits === undefined || edits.shared < leastShared) return undefined
  const shipped = blocksShipped[name]
  if (shipped === undefined) return size(edits) > 0 ? CopyKind.kept : undefined
  const copy = linesOf(source)
  const now = hashesOf(shipped)
  const before = new Set(versionsOf(name).flatMap(hashesOf))
  const onlyNow = new Set(now.filter((hash) => !before.has(hash)))
  const nowSet = new Set(now)
  const onlyBefore = new Set([...before].filter((hash) => !nowSet.has(hash)))
  const older = copy.filter(({ hash }) => onlyBefore.has(hash)).length
  const newer = copy.filter(({ hash }) => onlyNow.has(hash)).length
  if (older !== newer) return older > newer ? CopyKind.changed : undefined
  return size(edits) < size(editsAgainst(copy, now)) ? CopyKind.changed : undefined
}

function spans(lines: readonly number[]): string {
  const found: [number, number][] = []
  for (const line of lines) {
    const last = found.at(-1)
    if (last !== undefined && line <= last[1] + 1) last[1] = line
    else found.push([line, line])
  }
  return found.map(([from, to]) => (from === to ? String(from) : `${String(from)}-${String(to)}`)).join(", ")
}

export const addAgain = (items: readonly string[]) =>
  `\`npx shadcn@4.23.0 add ${items.map((item) => `@eskais/${item}`).join(" ")} --overwrite\``

// Spec: a copy of a block 0.13 ships, which the migration had to touch, is added again whole: what it has that its
// 0.12 version hadn't, and what it lost, are the person's edits, to make again on the new file.
export function copiedBlock(file: string, original: string, final: string): FoundNote | undefined {
  const item = blockFiles[basename(file)]
  if (item === undefined) return undefined
  const edits = editsOf(basename(file), final)
  const tail =
    original === final
      ? ""
      : " The migration renamed what 0.13 renamed in it, and it may not build until you add it again."
  if (edits === undefined || size(edits) === 0) {
    return {
      line: 1,
      text: final,
      message: `a 0.12 copy of @eskais/${item}, untouched: add it again with ${addAgain([item])}.${tail}`,
    }
  }
  const changes = [
    ...(edits.yours.length === 0 ? [] : [`your ${edits.yours.length === 1 ? "line" : "lines"} ${spans(edits.yours)}`]),
    ...edits.deleted.map(
      ({ after, count }) =>
        `${String(count)} ${count === 1 ? "line" : "lines"} of 0.12's you deleted ${after === 0 ? "at the top" : `after line ${String(after)}`}`,
    ),
  ]
  return {
    line: 1,
    text: final,
    message: `a 0.12 copy of @eskais/${item}, edited: ${changes.join(", ")}. Add it again with ${addAgain([item])} and make these edits again on it.${tail}`,
  }
}
